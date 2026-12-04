// Proxima: la próxima reunión en la barra superior de GNOME Shell.
// Los datos los trae helper/proxima-helper.js en un subproceso: libecal nunca se carga aquí.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import GnomeDesktop from 'gi://GnomeDesktop';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {countdown, groupByDay, panelState} from './lib/logic.js';

/** Cada cuánto se vuelven a leer los calendarios. */
const FETCH_SECS = 300;
/** Al abrir el menú se releen si los datos tienen más de esto. */
const MENU_FETCH_SECS = 30;
/** Si el helper no ha respondido en este tiempo, se mata. */
const HELPER_TIMEOUT_SECS = 45;

const nowSecs = () => Math.floor(Date.now() / 1000);

function hhmm(t) {
    return GLib.DateTime.new_from_unix_local(t).format('%H:%M');
}

function dayLabel(offset, t) {
    if (offset === 0)
        return 'Hoy';
    if (offset === 1)
        return 'Mañana';
    const s = GLib.DateTime.new_from_unix_local(t).format('%a %-d %b') ?? '';
    return s.charAt(0).toUpperCase() + s.slice(1);
}

function openUri(uri) {
    try {
        Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
    } catch (e) {
        Main.notifyError('Proxima', `No se pudo abrir el enlace: ${e.message}`);
    }
}

/**
 * Menú de Proxima. Dos ganchos:
 * - toggle(): mientras hay una reunión empezando con enlace, el clic (o Intro/espacio) en la
 *   barra entra en la llamada en vez de abrir el menú. Es lo que llama PanelMenu.Button al
 *   pulsar, tanto con ClickGesture (GNOME 50) como con vfunc_event (45–48).
 * - open(): el contenido se construye justo antes de abrir; PopupMenu no abre un menú vacío.
 */
class ProximaMenu extends PopupMenu.PopupMenu {
    constructor(sourceActor, {onToggle, onOpen}) {
        super(sourceActor, 0.5, St.Side.TOP);
        this._onToggle = onToggle;
        this._onOpen = onOpen;
    }

    toggle() {
        if (!this.isOpen && this._onToggle())
            return;
        super.toggle();
    }

    open(animate) {
        if (!this.isOpen)
            this._onOpen();
        super.open(animate);
    }
}

const ProximaIndicator = GObject.registerClass(
class ProximaIndicator extends PanelMenu.Button {
    _init(extensionPath) {
        super._init(0.5, 'Proxima');

        this._helperPath = GLib.build_filenamev([extensionPath, 'helper', 'proxima-helper.js']);
        this._events = [];
        this._loaded = false;
        this._error = null;
        this._failedSources = 0;
        this._calendars = -1;
        this._lastFetch = 0;
        this._join = null;
        this._joined = null;
        this._proc = null;
        this._cancellable = null;
        this._watchdogId = 0;
        this._nextHeader = null;

        this._label = new St.Label({
            text: 'Proxima…',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'proxima-panel-label',
        });
        this.add_child(this._label);

        this.setMenu(new ProximaMenu(this, {
            onToggle: () => this._joinFromPanel(),
            onOpen: () => {
                this._rebuildMenu();
                if (nowSecs() - this._lastFetch >= MENU_FETCH_SECS)
                    this._fetch();
            },
        }));

        // La cuenta atrás se recalcula con el mismo reloj que la barra: WallClock avisa justo
        // al cambiar el minuto que se muestra, y también tras suspender o si cambia la hora o
        // la zona horaria. Un temporizador propio cada N segundos se desfasa del reloj.
        this._clock = new GnomeDesktop.WallClock();
        this._clockId = this._clock.connect('notify::clock', () => {
            if (nowSecs() - this._lastFetch >= FETCH_SECS)
                this._fetch();
            this._update();
        });

        this.connect('destroy', () => this._onDestroy());
        this._fetch();
    }

    _onDestroy() {
        if (this._clockId) {
            this._clock.disconnect(this._clockId);
            this._clockId = 0;
        }
        this._clock = null;
        this._stopHelper();
    }

    _stopHelper() {
        if (this._watchdogId) {
            GLib.source_remove(this._watchdogId);
            this._watchdogId = 0;
        }
        this._cancellable?.cancel();
        this._cancellable = null;
        this._proc?.force_exit();
        this._proc = null;
    }

    /** Eventos que aún no han terminado (los datos pueden tener unos minutos). */
    _visibleEvents(now) {
        return this._events.filter(e => e.end > now);
    }

    _fetch() {
        if (this._proc)
            return;
        this._lastFetch = nowSecs();

        let proc;
        try {
            const gjs = GLib.find_program_in_path('gjs') ?? '/usr/bin/gjs';
            proc = Gio.Subprocess.new([gjs, '-m', this._helperPath],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
        } catch (e) {
            this._setError(`No se pudo lanzar el helper: ${e.message}`);
            return;
        }

        const cancellable = new Gio.Cancellable();
        this._proc = proc;
        this._cancellable = cancellable;
        this._watchdogId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, HELPER_TIMEOUT_SECS, () => {
            this._watchdogId = 0;
            proc.force_exit();
            return GLib.SOURCE_REMOVE;
        });

        proc.communicate_utf8_async(null, cancellable, (_p, res) => {
            // Si la extensión se ha desactivado entretanto, no se toca nada.
            if (cancellable.is_cancelled())
                return;
            if (this._watchdogId) {
                GLib.source_remove(this._watchdogId);
                this._watchdogId = 0;
            }
            this._proc = null;
            this._cancellable = null;

            let stdout = '', stderr = '';
            try {
                [, stdout, stderr] = proc.communicate_utf8_finish(res);
            } catch (e) {
                this._setError(e.message);
                return;
            }
            this._onHelperOutput(proc, stdout ?? '', stderr ?? '');
        });
    }

    _onHelperOutput(proc, stdout, stderr) {
        let data = null;
        try {
            data = JSON.parse(stdout.trim().split('\n').pop() || 'null');
        } catch {
            // Se informa abajo con lo que haya en stderr.
        }
        if (stderr.trim())
            console.warn(`Proxima: helper: ${stderr.trim()}`);

        if (!data?.ok || !Array.isArray(data.events)) {
            const why = data?.error ?? (proc.get_if_signaled()
                ? `el helper murió (señal ${proc.get_term_sig()})`
                : `el helper terminó con código ${proc.get_exit_status()}`);
            this._setError(why);
            return;
        }

        this._events = data.events;
        this._failedSources = data.failedSources ?? 0;
        this._calendars = data.calendars ?? -1;
        this._loaded = true;
        this._error = null;
        this._update();
        if (this.menu.isOpen)
            this._rebuildMenu();
    }

    _setError(message) {
        console.warn(`Proxima: ${message}`);
        this._error = message;
        this._update();
        if (this.menu.isOpen)
            this._rebuildMenu();
    }

    _update() {
        const now = nowSecs();
        if (!this._loaded) {
            this._label.text = this._error ? 'Calendario no disponible' : 'Proxima…';
            this._join = null;
            return;
        }
        const state = panelState(this._visibleEvents(now), now, this._joined);
        this._label.text = state.text;
        this._join = state.join;
        // Con el menú abierto, la cabecera sigue al reloj (siempre la de la reunión de debajo).
        if (this._nextHeader)
            this._nextHeader.item.label.text = `Próxima ${countdown(this._nextHeader.start, now)}`;
    }

    /** Clic en la barra: entra en la reunión si está empezando. Devuelve true si lo ha hecho. */
    _joinFromPanel() {
        this._update();
        if (!this._join)
            return false;
        // La flecha abajo también llama a toggle(): esa siempre abre el menú.
        const ev = Clutter.get_current_event();
        if (ev?.type() === Clutter.EventType.KEY_PRESS &&
            ![Clutter.KEY_space, Clutter.KEY_Return, Clutter.KEY_KP_Enter].includes(ev.get_key_symbol()))
            return false;
        const link = this._join;
        openUri(link);
        // A partir de aquí el clic vuelve a abrir el menú, como en el original.
        this._joined = link;
        this._update();
        return true;
    }

    _addHeader(text) {
        const header = new PopupMenu.PopupSeparatorMenuItem(text);
        this.menu.addMenuItem(header);
        return header;
    }

    _addInfo(text, onActivate = null) {
        const item = new PopupMenu.PopupMenuItem(text, {activate: !!onActivate, can_focus: !!onActivate});
        item.label.add_style_class_name('proxima-info');
        if (onActivate)
            item.connect('activate', onActivate);
        this.menu.addMenuItem(item);
    }

    _addEvent(e) {
        const link = e.link;
        const item = new PopupMenu.PopupBaseMenuItem({
            activate: !!link,
            hover: !!link,
            can_focus: !!link,
            style_class: 'proxima-event',
        });
        // Sin enlace la fila no hace nada, pero se lee con el color normal.
        item.remove_style_class_name('popup-inactive-menu-item');

        const bar = new St.Widget({style_class: 'proxima-color', y_align: Clutter.ActorAlign.CENTER});
        if (e.color)
            bar.set_style(`background-color: ${e.color};`);
        item.add_child(bar);

        const label = new St.Label({
            text: `${hhmm(e.start)} · ${e.title}`,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'proxima-event-label',
        });
        item.add_child(label);
        item.label_actor = label;

        if (link) {
            item.connect('activate', () => openUri(link));
            const copy = new St.Button({
                style_class: 'proxima-copy',
                child: new St.Icon({icon_name: 'edit-copy-symbolic', style_class: 'popup-menu-icon'}),
                accessible_name: 'Copiar enlace',
                can_focus: true,
                y_align: Clutter.ActorAlign.CENTER,
            });
            copy.connect('clicked', () => {
                St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, link);
                this.menu.close();
                Main.osdWindowManager.showAll(Gio.ThemedIcon.new('edit-copy-symbolic'),
                    'Enlace copiado', null, null);
            });
            item.add_child(copy);
        }
        this.menu.addMenuItem(item);
    }

    _rebuildMenu() {
        this.menu.removeAll();
        this._nextHeader = null;
        const now = nowSecs();

        if (!this._loaded) {
            if (this._error) {
                this._addInfo('No se pudieron leer los calendarios');
                this._addInfo(this._error);
            } else {
                this._addInfo('Cargando reuniones…');
            }
            return;
        }

        const events = this._visibleEvents(now);
        const {next} = panelState(events, now, this._joined);

        if (this._calendars === 0) {
            this._addInfo('No hay calendarios. Añade tu cuenta en Cuentas en línea…', () => {
                try {
                    GLib.spawn_command_line_async('gnome-control-center online-accounts');
                } catch (e) {
                    Main.notifyError('Proxima', `No se pudo abrir Configuración: ${e.message}`);
                }
            });
        }

        if (next >= 0) {
            const e = events[next];
            this._nextHeader = {item: this._addHeader(`Próxima ${countdown(e.start, now)}`), start: e.start};
            this._addEvent(e);
            if (e.link) {
                const join = new PopupMenu.PopupImageMenuItem('Unirse a la reunión', 'camera-web-symbolic');
                join.connect('activate', () => openUri(e.link));
                this.menu.addMenuItem(join);
            }
        }

        for (const group of groupByDay(events, now, next)) {
            this._addHeader(dayLabel(group.offset, group.events[0].start));
            group.events.forEach(e => this._addEvent(e));
        }

        if (events.length === 0)
            this._addInfo('Sin reuniones en los próximos 7 días');
        if (this._error)
            this._addInfo('No se pudo actualizar; se muestran los últimos datos');
        else if (this._failedSources > 0)
            this._addInfo(`${this._failedSources} calendario(s) no se pudieron leer`);

        const calendar = Shell.AppSystem.get_default().lookup_app('org.gnome.Calendar.desktop');
        if (calendar) {
            this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
            this.menu.addAction('Abrir Calendario', () => calendar.activate());
        }
    }
});

export default class ProximaExtension extends Extension {
    enable() {
        this._indicator = new ProximaIndicator(this.path);
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, 'right');
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
