// Helper de Proxima: lee los calendarios de Evolution Data Server (los de Cuentas en línea)
// y escribe por stdout un JSON con las reuniones de los próximos 7 días ya filtradas.
//
// Corre como subproceso de la extensión para no cargar libecal dentro de gnome-shell:
// si EDS se cuelga o libecal falla, cae este proceso, no la sesión.
//
//   gjs -m proxima-helper.js                      # reuniones
//   gjs -m proxima-helper.js --hide UID --hide UID  # sin esos calendarios
//   gjs -m proxima-helper.js --sources            # solo la lista de calendarios (para Ajustes)
//   gjs -m proxima-helper.js --refresh            # pide a EDS que sincronice y lee como siempre
//
// `--refresh` pide a cada calendario visible que se sincronice ya con su servidor (Google,
// CalDAV…) y devuelve lo que EDS tiene en ese momento. La sincronización sigue dentro de EDS
// después de salir: cuando trae algo nuevo, la extensión se entera por D-Bus y vuelve a leer.
//
// Variables de entorno:
//   PROXIMA_FIXTURE=fichero.json  usa eventos de prueba en vez de EDS (ver tests/fixtures).
//   PROXIMA_HELPER_LOG=fichero    apunta en él cada ejecución («read» o «refresh»), para las
//                                 pruebas de la shell aislada.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import {selectEvents, startOfDay, validColor} from '../lib/logic.js';

const CONNECT_WAIT_SECS = 5;

function out(obj) {
    print(JSON.stringify(obj));
}

function readFixture(path) {
    const [, bytes] = GLib.file_get_contents(path);
    return JSON.parse(new TextDecoder().decode(bytes));
}

/** Eventos de prueba con horas relativas a ahora (`offsetMin`, `durationMin`). */
function fixtureEvents(path, now, hidden) {
    const data = readFixture(path);
    const names = new Map((data.calendars ?? []).map(c => [c.id, c.name]));
    return data.events
        .map(e => ({
            attendees: [],
            selfEmails: [],
            texts: [],
            calendarId: 'trabajo',
            ...e,
            start: now + Math.round(e.offsetMin * 60),
            end: now + Math.round((e.offsetMin + (e.durationMin ?? 30)) * 60),
        }))
        .map(e => ({calendar: names.get(e.calendarId) ?? 'Trabajo', ...e}))
        .filter(e => !hidden.has(e.calendarId));
}

/** Argumentos: `--sources`, `--refresh` y `--hide UID` (repetible). */
function parseArgs(argv) {
    const hidden = new Set();
    let sources = false, refresh = false;
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--sources')
            sources = true;
        else if (argv[i] === '--refresh')
            refresh = true;
        else if (argv[i] === '--hide' && i + 1 < argv.length)
            hidden.add(argv[++i]);
    }
    return {sources, refresh, hidden};
}

function logRun(mode) {
    const path = GLib.getenv('PROXIMA_HELPER_LOG');
    if (!path)
        return;
    const stream = Gio.File.new_for_path(path).append_to(Gio.FileCreateFlags.NONE, null);
    stream.write_all(new TextEncoder().encode(`${mode}\n`), null);
    stream.close(null);
}

async function openRegistry() {
    const {default: EDataServer} = await import('gi://EDataServer?version=1.2');
    return {EDataServer, registry: EDataServer.SourceRegistry.new_sync(null)};
}

// Liberar el registro antes de que gjs recoja basura al salir: si no, source_registry_dispose
// itera el bucle principal durante el GC final y gjs muere con SIGSEGV.
function closeRegistry(registry) {
    registry.run_dispose();
    const ctx = GLib.MainContext.default();
    while (ctx.iteration(false))
        ;
}

/** Calendarios activos y marcados, como los que lee edsEvents, sin abrir ninguno. */
async function edsSources() {
    const {EDataServer, registry} = await openRegistry();
    try {
        return registry.list_sources(EDataServer.SOURCE_EXTENSION_CALENDAR)
            .filter(source => registry.check_enabled(source) &&
                source.get_extension(EDataServer.SOURCE_EXTENSION_CALENDAR).get_selected())
            .map(source => ({
                id: source.get_uid(),
                name: source.get_display_name(),
                color: validColor(source.get_extension(EDataServer.SOURCE_EXTENSION_CALENDAR).get_color()),
            }))
            .sort((a, b) => a.name.localeCompare(b.name));
    } finally {
        closeRegistry(registry);
    }
}

async function edsEvents(now, until, hidden, refresh) {
    // Imports dinámicos: con PROXIMA_FIXTURE no hace falta EDS instalado.
    const {EDataServer, registry} = await openRegistry();
    const {default: ECal} = await import('gi://ECal?version=2.0');
    const {default: ICalGLib} = await import('gi://ICalGLib?version=3.0');

    const clients = [];
    const raw = [];
    let failedSources = 0;
    let badEvents = 0;
    let calendars = 0;
    let hiddenCount = 0;
    let refreshed = 0;
    const tz = ECal.util_get_system_timezone();

    const toUnix = t => t.as_timet_with_zone(t.get_timezone() ?? tz);
    // Valores enumerados leídos como texto: los getters tipados (get_status(), get_partstat())
    // lanzan excepción en gjs cuando la propiedad no existe.
    const param = (prop, kind) => {
        const p = prop.get_first_parameter(kind);
        if (!p)
            return '';
        // «CN="Ana Ruiz"» → «Ana Ruiz». Solo el primer «=»: el valor puede llevar más.
        const s = p.as_ical_string();
        return s.slice(s.indexOf('=') + 1).trim().replace(/^"(.*)"$/su, '$1');
    };
    const partstat = prop => param(prop, ICalGLib.ParameterKind.PARTSTAT_PARAMETER).toUpperCase();
    const props = (comp, kind) => {
        const list = [];
        for (let p = comp.get_first_property(kind); p; p = comp.get_next_property(kind))
            list.push(p);
        return list;
    };
    const recurrenceId = comp => {
        const p = comp.get_first_property(ICalGLib.PropertyKind.RECURRENCEID_PROPERTY);
        return p ? p.get_recurrenceid().as_ical_string() : null;
    };
    const instance = (comp, start, end) => {
        const status = comp.get_first_property(ICalGLib.PropertyKind.STATUS_PROPERTY);
        const url = comp.get_first_property(ICalGLib.PropertyKind.URL_PROPERTY);
        const texts = [url?.get_value_as_string(), comp.get_location(), comp.get_description()];
        // Google guarda aquí el enlace de Meet; normalmente también va en la descripción.
        for (const p of props(comp, ICalGLib.PropertyKind.X_PROPERTY)) {
            if (p.get_x_name() === 'X-GOOGLE-CONFERENCE')
                texts.push(p.get_x());
        }
        return {
            uid: comp.get_uid() ?? '',
            title: comp.get_summary() ?? '',
            start: toUnix(start),
            end: toUnix(end),
            allDay: start.is_date(),
            cancelled: (status?.get_value_as_string() ?? '').trim().toUpperCase() === 'CANCELLED',
            attendees: props(comp, ICalGLib.PropertyKind.ATTENDEE_PROPERTY)
                .map(p => ({
                    email: p.get_attendee() ?? '',
                    name: param(p, ICalGLib.ParameterKind.CN_PARAMETER),
                    partstat: partstat(p),
                    cutype: param(p, ICalGLib.ParameterKind.CUTYPE_PARAMETER).toUpperCase(),
                })),
            location: comp.get_location(),
            // Para abrir el evento en Calendario de GNOME («origen:uid:recurrencia»).
            rid: recurrenceId(comp),
            texts,
        };
    };

    try {
        for (const source of registry.list_sources(EDataServer.SOURCE_EXTENSION_CALENDAR)) {
            const cal = source.get_extension(EDataServer.SOURCE_EXTENSION_CALENDAR);
            // Solo los calendarios activos y marcados, como el calendario de la propia shell.
            if (!registry.check_enabled(source) || !cal.get_selected())
                continue;
            // Los que se han apagado en Ajustes de Proxima ni se abren.
            if (hidden.has(source.get_uid())) {
                hiddenCount++;
                continue;
            }

            let client;
            try {
                client = ECal.Client.connect_sync(source, ECal.ClientSourceType.EVENTS,
                    CONNECT_WAIT_SECS, null);
            } catch (e) {
                failedSources++;
                printerr(`proxima-helper: no se pudo abrir un calendario: ${e.message}`);
                continue;
            }
            clients.push(client);
            calendars++;
            if (tz)
                client.set_default_timezone(tz);

            // Solo programa la sincronización (vuelve en ~1 ms): EDS la hace en su proceso.
            // Los calendarios locales no la admiten.
            if (refresh && client.check_refresh_supported()) {
                try {
                    client.refresh_sync(null);
                    refreshed++;
                } catch (e) {
                    printerr(`proxima-helper: no se pudo sincronizar un calendario: ${e.message}`);
                }
            }

            const selfEmails = [];
            try {
                const [ok, email] = client.get_backend_property_sync('cal-email-address', null);
                if (ok && email)
                    selfEmails.push(...email.split(','));
            } catch {
                // Calendarios locales o de cumpleaños: no tienen correo de cuenta.
            }
            const color = cal.get_color();
            const calendar = source.get_display_name();
            const calendarId = source.get_uid();

            try {
                client.generate_instances_sync(now, until, null, (comp, start, end) => {
                    // Una excepción aquí cortaría la generación en silencio: se salta solo
                    // ese evento y se sigue.
                    try {
                        raw.push({...instance(comp, start, end), selfEmails, color, calendar, calendarId});
                    } catch (e) {
                        badEvents++;
                        printerr(`proxima-helper: evento ilegible: ${e.message}`);
                    }
                    return true;
                });
            } catch (e) {
                failedSources++;
                printerr(`proxima-helper: no se pudieron leer eventos: ${e.message}`);
            }
        }
    } finally {
        // Los clientes no se liberan a mano: run_dispose() en un ECal.Client con señales
        // pendientes revienta. Se sueltan solos al salir.
        closeRegistry(registry);
    }
    return {raw, calendars, failedSources, badEvents, hidden: hiddenCount, refreshed};
}

async function main() {
    const now = Math.floor(Date.now() / 1000);
    // Desde el principio del día (o 1 h antes, de madrugada) para la línea del día y las
    // reuniones en curso; selectEvents descarta las terminadas de otros días.
    const dayStart = startOfDay(now);
    const from = Math.min(dayStart, now - 3600);
    const until = now + 7 * 86400;
    const fixture = GLib.getenv('PROXIMA_FIXTURE');
    const args = parseArgs(System.programArgs);

    if (args.sources) {
        const sources = fixture ? readFixture(fixture).calendars ?? [] : await edsSources();
        out({ok: true, sources});
        return;
    }

    logRun(args.refresh ? 'refresh' : 'read');
    let raw, calendars = 1, failedSources = 0, badEvents = 0, hidden = 0, refreshed = 0;
    if (fixture) {
        raw = fixtureEvents(fixture, now, args.hidden);
    } else {
        ({raw, calendars, failedSources, badEvents, hidden, refreshed} =
            await edsEvents(from, until, args.hidden, args.refresh));
    }

    out({
        ok: true, now, calendars, hidden, failedSources, badEvents, refreshed,
        events: selectEvents(raw, now, dayStart),
    });
}

try {
    await main();
} catch (e) {
    out({ok: false, error: String(e?.message ?? e)});
    System.exit(1);
}
