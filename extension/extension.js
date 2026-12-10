// Proxima: la próxima reunión en la barra superior de GNOME Shell.
// Los datos los trae helper/proxima-helper.js en un subproceso: libecal nunca se carga aquí.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Graphene from 'gi://Graphene';
import GnomeDesktop from 'gi://GnomeDesktop';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {
    avatarRow, barState, calendarChanged, cardLabel, dayOffset, dayTimeline, dndAction, dueReminders, followUpText,
    groupByDay, hhmm, inMeeting, isFollowing, refreshAllowed, reminderKey, reminderText, timeRange, truncate,
    Debouncer, EDS_CALENDAR_IFACE, SNOOZE_MIN,
} from './lib/logic.js';

/**
 * Respaldo: cada cuánto se vuelven a leer los calendarios aunque EDS no haya avisado de ningún
 * cambio. Lo normal es enterarse antes, por D-Bus (ver _watchEds).
 */
const FETCH_SECS = 900;
/** Al abrir el menú se releen si los datos tienen más de esto. */
const MENU_FETCH_SECS = 30;
/**
 * Tras pedir a EDS que sincronice, el menú dice «Actualizando…» al menos este tiempo: lo que
 * tarda la sincronización con Google (~1 s) más la espera de los avisos de cambio.
 */
const REFRESH_SETTLE_SECS = 6;
/** Los avisos de cambio de EDS se agrupan: se lee 2 s después del último, y como mucho a los 10 s. */
const CHANGE_DEBOUNCE_MS = 2000;
const CHANGE_MAX_WAIT_MS = 10000;
/** Si el helper no ha respondido en este tiempo, se mata. */
const HELPER_TIMEOUT_SECS = 45;
/** El título de la tarjeta va en dos líneas como mucho: esto cabe de sobra. */
const CARD_TITLE_MAX = 90;

const CALENDAR_APP = 'org.gnome.Calendar.desktop';
/** Nombre del atajo: es también la clave de los ajustes. */
const SHORTCUT_KEY = 'join-shortcut';
const SCHEMA_ID = 'org.gnome.shell.extensions.proxima';
/**
 * Mientras Proxima tiene puesto No molestar, aquí se guarda el valor anterior de show-banners.
 * Es un fichero y no memoria para que, si la shell se cae a media reunión, se restaure al
 * volver a cargar la extensión.
 */
const DND_STATE_FILE = GLib.build_filenamev([GLib.get_user_state_dir(), 'proxima-gnome', 'dnd-previous-banners']);

// Las notificaciones cambiaron de API en GNOME 46 (parámetros en un objeto).
const SHELL_MAJOR = parseInt(Config.PACKAGE_VERSION, 10);

function newSource() {
    if (SHELL_MAJOR >= 46)
        return new MessageTray.Source({title: 'Proxima', iconName: 'x-office-calendar-symbolic'});
    return new MessageTray.Source('Proxima', 'x-office-calendar-symbolic');
}

function newNotification(source, {title, body, iconName, urgency}) {
    if (SHELL_MAJOR >= 46)
        return new MessageTray.Notification({source, title, body, iconName, urgency});
    const n = new MessageTray.Notification(source, title, body, {gicon: Gio.ThemedIcon.new(iconName)});
    n.setUrgency(urgency);
    return n;
}

function showNotification(source, notification) {
    if (SHELL_MAJOR >= 46)
        source.addNotification(notification);
    else
        source.showNotification(notification);
}

const nowSecs = () => Math.floor(Date.now() / 1000);

// St.BoxLayout pasó de `vertical` a `orientation` en GNOME 48.
const HAS_ORIENTATION = !!GObject.Object.find_property.call(St.BoxLayout, 'orientation');

function vbox(params = {}) {
    return new St.BoxLayout(HAS_ORIENTATION
        ? {...params, orientation: Clutter.Orientation.VERTICAL}
        : {...params, vertical: true});
}

function hbox(params = {}) {
    return new St.BoxLayout(params);
}

function label(text, style_class, params = {}) {
    return new St.Label({text, style_class, y_align: Clutter.ActorAlign.CENTER, ...params});
}

function dayLabel(offset, t) {
    if (offset === 0)
        return 'Hoy';
    if (offset === 1)
        return 'Mañana';
    const s = GLib.DateTime.new_from_unix_local(t).format('%A %-d %b') ?? '';
    return s.charAt(0).toUpperCase() + s.slice(1);
}

function openUri(uri) {
    try {
        Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
    } catch (e) {
        Main.notifyError('Proxima', `No se pudo abrir el enlace: ${e.message}`);
    }
}

function calendarApp() {
    return Shell.AppSystem.get_default().lookup_app(CALENDAR_APP);
}

/** Abre el evento en Calendario de GNOME («origen:uid[:recurrencia]»), o solo la app. */
function openInCalendar(e) {
    const app = calendarApp();
    if (!app)
        return;
    const id = e?.calendarId && e.uid ? [e.calendarId, e.uid, e.rid].filter(Boolean).join(':') : null;
    if (id && GLib.find_program_in_path('gnome-calendar')) {
        try {
            Gio.AppInfo.create_from_commandline(`gnome-calendar --uuid ${GLib.shell_quote(id)}`, null,
                Gio.AppInfoCreateFlags.SUPPORTS_STARTUP_NOTIFICATION)
                .launch([], global.create_app_launch_context(0, -1));
            return;
        } catch (err) {
            console.warn(`Proxima: no se pudo abrir el evento en Calendario: ${err.message}`);
        }
    }
    app.activate();
}

/**
 * Coloca los hijos de la línea del día por fracciones del ancho (0–1), sin recalcular
 * píxeles a mano cada vez que cambia el tamaño.
 */
const TimelineLayout = GObject.registerClass(
class ProximaTimelineLayout extends Clutter.LayoutManager {
    _init() {
        super._init();
        this.items = [];
    }

    vfunc_get_preferred_width() {
        return [0, 0];
    }

    vfunc_get_preferred_height() {
        return [0, 0];
    }

    vfunc_allocate(_container, box) {
        const w = box.get_width();
        const h = box.get_height();
        for (const it of this.items) {
            const x1 = Math.round(it.left * w);
            const x2 = it.px ? x1 + it.px : Math.max(x1 + 2, Math.round((it.left + it.width) * w));
            it.actor.allocate(new Clutter.ActorBox({
                x1, x2, y1: -(it.overhang ?? 0), y2: h + (it.overhang ?? 0),
            }));
        }
    }
});

/**
 * Menú de Proxima. Dos ganchos:
 * - toggle(): mientras hay una reunión empezando con enlace, el clic (o Intro/espacio) en la
 *   barra entra en la llamada en vez de abrir el menú. Es lo que llama PanelMenu.Button al
 *   pulsar, tanto con ClickGesture (GNOME 50 y 51) como con vfunc_event (45–48).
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

const BAR_STYLES = ['proxima-quiet', 'proxima-amber', 'proxima-join', 'proxima-muted'];

const ProximaIndicator = GObject.registerClass(
class ProximaIndicator extends PanelMenu.Button {
    _init(extension, settings) {
        super._init(0.5, 'Proxima');

        this._extension = extension;
        this._settings = settings;
        this._helperPath = GLib.build_filenamev([extension.path, 'helper', 'proxima-helper.js']);
        this._events = [];
        this._loaded = false;
        this._error = null;
        this._failedSources = 0;
        this._calendars = -1;
        this._lastFetch = 0;
        // Última sincronización pedida a EDS al abrir el menú (null: ninguna).
        this._lastRefresh = null;
        // Lectura pedida mientras el helper estaba en marcha: 'read', 'refresh' o null.
        this._queued = null;
        this._syncing = false;
        this._settleId = 0;
        this._syncLabel = null;
        this._join = null;
        this._joined = null;
        this._proc = null;
        this._cancellable = null;
        this._watchdogId = 0;
        this._live = null;
        this._hidden = 0;
        // Formato de la barra: 'auto', 'compact' o 'full'.
        this._format = settings.get_string('panel-format');
        this._translucent = settings.get_boolean('translucent-menu');
        // Avisos ya dados: viven en la extensión para no repetirlos al bloquear y desbloquear.
        this._sent = extension.sentReminders;
        this._snoozed = new Map();
        this._source = null;
        this._notifications = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        this._settingsIds = [
            settings.connect('changed::panel-format', () => {
                this._format = settings.get_string('panel-format');
                this._update();
            }),
            settings.connect('changed::show-when-empty', () => this._update()),
            settings.connect('changed::translucent-menu', () => {
                this._translucent = settings.get_boolean('translucent-menu');
                this._applyTheme();
            }),
            settings.connect('changed::hidden-calendars', () => {
                this._stopHelper();
                this._fetch();
            }),
            settings.connect('changed::dnd-during-meetings', () => this._syncDnd(nowSecs())),
        ];
        // Si la shell se cerró o se cayó con No molestar puesto por Proxima, se quita ya;
        // si hay una reunión en curso, se vuelve a poner al llegar los datos.
        this._restoreDnd();

        this.add_style_class_name('proxima-button');
        this._buildBar();

        this.setMenu(new ProximaMenu(this, {
            onToggle: () => this._joinFromPanel(),
            onOpen: () => {
                this._rebuildMenu();
                const now = nowSecs();
                if (refreshAllowed(this._lastRefresh, now))
                    this._refresh(now);
                else if (now - this._lastFetch >= MENU_FETCH_SECS)
                    this._fetch();
            },
        }));
        this.menu.actor.add_style_class_name('proxima-menu');
        this.menu.connect('open-state-changed', (_m, open) => {
            if (!open)
                this._live = null;
        });

        // Claro u oscuro según el esquema del sistema, como las apps.
        this._interface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._schemeId = this._interface.connect('changed::color-scheme', () => this._applyTheme());
        this._applyTheme();

        // La cuenta atrás se recalcula con el mismo reloj que la barra: WallClock avisa justo
        // al cambiar el minuto que se muestra, y también tras suspender o si cambia la hora o
        // la zona horaria. Un temporizador propio cada N segundos se desfasa del reloj.
        this._clock = new GnomeDesktop.WallClock();
        this._clockId = this._clock.connect('notify::clock', () => {
            if (nowSecs() - this._lastFetch >= FETCH_SECS)
                this._fetch();
            this._update();
        });

        this._watchEds();
        this.connect('destroy', () => this._onDestroy());
        this._fetch();
    }

    /**
     * Se entera al momento de los cambios en los calendarios de Evolution Data Server, sin
     * procesos ni libecal: cada calendario abierto en EDS publica en D-Bus su propiedad Revision,
     * que cambia cuando se crea, modifica o borra un evento (también al sincronizar con Google, si
     * trae algo). Aquí solo se escucha la señal PropertiesChanged en el bus de sesión; la lectura
     * la sigue haciendo el helper, con los avisos agrupados para no lanzarlo diez veces seguidas.
     */
    _watchEds() {
        this._changes = new Debouncer(() => this._fetch(), {
            delay: CHANGE_DEBOUNCE_MS,
            maxWait: CHANGE_MAX_WAIT_MS,
            schedule: (ms, cb) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
                cb();
                return GLib.SOURCE_REMOVE;
            }),
            cancel: id => GLib.source_remove(id),
            now: () => GLib.get_monotonic_time() / 1000,
        });
        // arg0 es la interfaz cuyas propiedades cambian: el bus solo nos manda las de calendarios.
        this._edsSignalId = Gio.DBus.session.signal_subscribe(null, 'org.freedesktop.DBus.Properties',
            'PropertiesChanged', null, EDS_CALENDAR_IFACE, Gio.DBusSignalFlags.NONE,
            (_conn, _sender, _path, _iface, _signal, params) => {
                const [iface, changed, invalidated] = params.deepUnpack();
                if (calendarChanged(iface, changed, invalidated))
                    this._changes.trigger();
            });
    }

    /**
     * Al abrir el menú: pide a EDS que sincronice ya (como mucho una vez por minuto) y lee lo que
     * tenga. Lo que traiga la sincronización llega después por _watchEds.
     */
    _refresh(now) {
        this._lastRefresh = now;
        this._setSyncing(true);
        if (this._settleId)
            GLib.source_remove(this._settleId);
        this._settleId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, REFRESH_SETTLE_SECS, () => {
            this._settleId = 0;
            this._maybeEndSync();
            return GLib.SOURCE_REMOVE;
        });
        this._fetch({refresh: true});
    }

    /** «Actualizando…» se quita cuando ha pasado la espera y no queda ninguna lectura pendiente. */
    _maybeEndSync() {
        if (this._syncing && !this._settleId && !this._proc && !this._queued && !this._changes.pending)
            this._setSyncing(false);
    }

    _setSyncing(on) {
        this._syncing = on;
        if (this._syncLabel)
            this._syncLabel.visible = on;
    }

    _buildBar() {
        this._icon = new St.Icon({style_class: 'proxima-bar-icon', icon_size: 14, y_align: Clutter.ActorAlign.CENTER});
        this._dot = new St.Widget({style_class: 'proxima-dot', y_align: Clutter.ActorAlign.CENTER, visible: false});
        this._label = label('Proxima…', 'proxima-bar-label');
        this._label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        const row = hbox({style_class: 'proxima-bar-row', y_align: Clutter.ActorAlign.CENTER});
        row.add_child(this._icon);
        row.add_child(this._dot);
        row.add_child(this._label);

        // Línea fina de progreso de la reunión en curso, pegada abajo.
        this._progressFill = new St.Widget({
            style_class: 'proxima-progress-fill', x_expand: true, pivot_point: new Graphene.Point({x: 0, y: 0.5}),
        });
        this._progress = new St.Bin({
            style_class: 'proxima-progress', child: this._progressFill, x_expand: true, y_expand: true,
            x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.END, visible: false,
        });

        const bin = new St.Widget({layout_manager: new Clutter.BinLayout(), y_expand: true});
        bin.add_child(row);
        bin.add_child(this._progress);
        this.add_child(bin);
    }

    _applyTheme() {
        const light = this._interface.get_string('color-scheme') === 'prefer-light';
        const actor = this.menu.actor;
        actor.remove_style_class_name(light ? 'proxima-dark' : 'proxima-light');
        actor.add_style_class_name(light ? 'proxima-light' : 'proxima-dark');
        if (this._translucent)
            actor.add_style_class_name('proxima-glass');
        else
            actor.remove_style_class_name('proxima-glass');
    }

    _onDestroy() {
        for (const id of this._settingsIds)
            this._settings.disconnect(id);
        this._settingsIds = [];
        this._restoreDnd();
        this._snoozed.clear();
        this._source?.destroy();
        this._source = null;
        this._notifications = null;
        this._settings = null;
        if (this._clockId) {
            this._clock.disconnect(this._clockId);
            this._clockId = 0;
        }
        this._clock = null;
        if (this._schemeId) {
            this._interface.disconnect(this._schemeId);
            this._schemeId = 0;
        }
        this._interface = null;
        this._live = null;
        if (this._edsSignalId) {
            Gio.DBus.session.signal_unsubscribe(this._edsSignalId);
            this._edsSignalId = 0;
        }
        this._changes.cancel();
        if (this._settleId) {
            GLib.source_remove(this._settleId);
            this._settleId = 0;
        }
        this._syncLabel = null;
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
        this._queued = null;
    }

    /** Eventos que aún no han terminado (los datos pueden tener unos minutos). */
    _visibleEvents(now) {
        return this._events.filter(e => e.end > now);
    }

    /** Lanza el helper; con `refresh`, pide antes a EDS que sincronice (`--refresh`). */
    _fetch({refresh = false} = {}) {
        if (this._proc) {
            // Lo que se pida mientras lee el helper se lee justo después: así no se pierde un
            // cambio que EDS anuncie a media lectura.
            this._queued = refresh || this._queued === 'refresh' ? 'refresh' : 'read';
            return;
        }
        this._lastFetch = nowSecs();

        let proc;
        try {
            const gjs = GLib.find_program_in_path('gjs') ?? '/usr/bin/gjs';
            const hide = this._settings.get_strv('hidden-calendars').flatMap(id => ['--hide', id]);
            const args = refresh ? ['--refresh', ...hide] : hide;
            proc = Gio.Subprocess.new([gjs, '-m', this._helperPath, ...args],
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
                this._afterHelper();
                return;
            }
            try {
                this._onHelperOutput(proc, stdout ?? '', stderr ?? '');
            } finally {
                this._afterHelper();
            }
        });
    }

    _afterHelper() {
        const queued = this._queued;
        this._queued = null;
        if (queued)
            this._fetch({refresh: queued === 'refresh'});
        else
            this._maybeEndSync();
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
        this._hidden = data.hidden ?? 0;
        // Fuera los avisos ya dados de reuniones que ya no están.
        const live = new Set(data.events.flatMap(e => [reminderKey('start', e), reminderKey('followup', e)]));
        for (const key of this._sent) {
            if (!live.has(key))
                this._sent.delete(key);
        }
        this._loaded = true;
        this._error = null;
        this._update({menu: false});
        if (this.menu.isOpen)
            this._rebuildMenu();
    }

    _setError(message) {
        console.warn(`Proxima: ${message}`);
        this._error = message;
        this._update({menu: false});
        if (this.menu.isOpen)
            this._rebuildMenu();
    }

    _setBar({text, label: full, icon, style, dot, progress}) {
        for (const s of BAR_STYLES)
            this.remove_style_class_name(s);
        this.add_style_class_name(`proxima-${style}`);
        this._label.text = text;
        this._label.visible = !!text;
        this._icon.visible = !!icon;
        if (icon)
            this._icon.icon_name = icon;
        this._dot.visible = !!dot;
        this._progress.visible = progress !== null && progress !== undefined;
        if (this._progress.visible)
            this._progressFill.scale_x = Math.max(0.02, progress);
        this.accessible_name = `Proxima: ${full}`;
    }

    _state(now) {
        return barState(this._visibleEvents(now), now, {joined: this._joined, format: this._format});
    }

    /** Repinta la barra y, con el menú abierto, lo que en él depende del minuto. */
    _update({menu = true} = {}) {
        const now = nowSecs();
        if (!this._loaded) {
            const text = this._error ? 'Calendario no disponible' : 'Proxima…';
            this._setBar({
                text: this._format === 'compact' ? '' : text, label: text,
                icon: 'x-office-calendar-symbolic', style: 'muted', dot: false, progress: null,
            });
            this._join = null;
            return;
        }
        const state = this._state(now);
        this._setBar(state);
        this._join = state.join;
        // «Mostrar cuando no hay reuniones» apagado: fuera de la barra en el día libre.
        this.visible = state.kind !== 'free' || this._settings.get_boolean('show-when-empty');
        if (!this.visible && this.menu.isOpen)
            this.menu.close();
        else if (menu && this.menu.isOpen)
            this._refreshMenu(now);
        this._checkReminders(now);
        this._syncDnd(now);
    }

    /** Entra en una llamada desde fuera de la barra (aviso o atajo). */
    _joinLink(link) {
        this.menu.close();
        openUri(link);
        this._joined = link;
        this._update();
    }

    /** Atajo de teclado: une a la reunión en curso o a la siguiente con enlace. */
    joinShortcut() {
        const now = nowSecs();
        const events = this._loaded ? this._visibleEvents(now) : [];
        const e = events[this._state(now).joinTarget];
        if (!e) {
            Main.osdWindowManager.showAll(Gio.ThemedIcon.new('x-office-calendar-symbolic'),
                'Ninguna reunión con enlace', null, null);
            return;
        }
        this._joinLink(e.link);
    }

    // --- Avisos ---

    _notify({title, body, iconName, actions}) {
        if (!this._source) {
            this._source = newSource();
            this._source.connect('destroy', () => {
                this._source = null;
            });
            Main.messageTray.add(this._source);
        }
        // Con el No molestar que ha puesto Proxima, los avisos de reuniones se siguen viendo.
        const urgency = this._dndActive()
            ? MessageTray.Urgency.CRITICAL : MessageTray.Urgency.HIGH;
        const n = newNotification(this._source, {title, body, iconName, urgency});
        for (const [text, callback] of actions)
            n.addAction(text, callback);
        showNotification(this._source, n);
    }

    _remindStart(e, now) {
        const actions = [];
        if (e.link)
            actions.push(['Unirse', () => this._joinLink(e.link)]);
        actions.push([`Recordar en ${SNOOZE_MIN} min`, () => {
            // Por minutos del reloj, como la barra.
            this._snoozed.set(reminderKey('start', e), (Math.floor(nowSecs() / 60) + SNOOZE_MIN) * 60);
        }]);
        this._notify({
            ...reminderText(e, now),
            iconName: e.link ? 'camera-video-symbolic' : 'x-office-calendar-symbolic',
            actions,
        });
    }

    _remindFollowUp(current, next, now) {
        this._notify({
            ...followUpText(current, next, now),
            iconName: 'go-next-symbolic',
            actions: next.link ? [['Unirse a la siguiente', () => this._joinLink(next.link)]] : [],
        });
    }

    _checkReminders(now) {
        const events = this._visibleEvents(now);
        const due = dueReminders(events, now, {
            before: this._settings.get_int('notify-before-minutes'),
            backToBack: this._settings.get_boolean('notify-back-to-back'),
        }, this._sent);
        for (const r of due) {
            this._sent.add(r.key);
            if (r.kind === 'start')
                this._remindStart(events[r.index], now);
            else
                this._remindFollowUp(events[r.index], events[r.follow], now);
        }
        for (const [key, at] of this._snoozed) {
            if (now < at)
                continue;
            this._snoozed.delete(key);
            const e = events.find(x => reminderKey('start', x) === key);
            if (e)
                this._remindStart(e, now);
        }
    }

    // --- No molestar ---

    /** Pone No molestar al entrar en una reunión y lo quita al acabar, si está activado. */
    _syncDnd(now) {
        const enabled = this._settings.get_boolean('dnd-during-meetings');
        if (!this._loaded) {
            if (!enabled)
                this._restoreDnd();
            return;
        }
        const action = dndAction({
            enabled,
            meeting: inMeeting(this._visibleEvents(now), now),
            active: this._dndActive(),
        });
        if (action === 'on') {
            const previous = this._notifications.get_boolean('show-banners');
            // Primero se apunta el valor anterior: si no se puede, No molestar no se toca.
            try {
                GLib.mkdir_with_parents(GLib.path_get_dirname(DND_STATE_FILE), 0o700);
                GLib.file_set_contents(DND_STATE_FILE, previous ? 'true' : 'false');
            } catch (e) {
                console.warn(`Proxima: no se pudo guardar el estado de No molestar: ${e.message}`);
                return;
            }
            this._notifications.set_boolean('show-banners', false);
        } else if (action === 'restore') {
            this._restoreDnd();
        }
    }

    /** ¿Ha puesto Proxima No molestar (y aún no lo ha quitado)? */
    _dndActive() {
        return GLib.file_test(DND_STATE_FILE, GLib.FileTest.EXISTS);
    }

    /** Deja show-banners como estaba antes de que Proxima pusiera No molestar. */
    _restoreDnd() {
        if (!this._dndActive())
            return;
        let previous = true;
        try {
            const [, bytes] = GLib.file_get_contents(DND_STATE_FILE);
            previous = new TextDecoder().decode(bytes).trim() !== 'false';
        } catch (e) {
            console.warn(`Proxima: no se pudo leer el estado de No molestar: ${e.message}`);
        }
        // Ante la duda, avisos visibles: No molestar nunca se queda puesto por error.
        this._notifications.set_boolean('show-banners', previous);
        GLib.unlink(DND_STATE_FILE);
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
        // A partir de aquí el clic vuelve a abrir el menú.
        this._joined = link;
        this._update();
        return true;
    }

    // --- Menú ---

    /** Elemento del menú que solo hace de contenedor: sin resaltado ni foco propio. */
    _addPlain(child, extraClass = null) {
        const item = new PopupMenu.PopupBaseMenuItem({
            reactive: false, can_focus: false, activate: false, hover: false,
            style_class: 'proxima-plain',
        });
        item.remove_style_class_name('popup-inactive-menu-item');
        if (extraClass)
            item.add_style_class_name(extraClass);
        child.x_expand = true;
        item.add_child(child);
        this.menu.addMenuItem(item);
        return item;
    }

    _addInfo(text, onActivate = null) {
        const item = new PopupMenu.PopupMenuItem(text, {activate: !!onActivate, can_focus: !!onActivate});
        item.add_style_class_name('proxima-info');
        item.label.clutter_text.line_wrap = true;
        if (onActivate)
            item.connect('activate', onActivate);
        this.menu.addMenuItem(item);
    }

    _iconButton(iconName, accessibleName, onClicked) {
        const button = new St.Button({
            style_class: 'proxima-icon-button',
            child: new St.Icon({icon_name: iconName, icon_size: 16}),
            accessible_name: accessibleName,
            can_focus: true,
        });
        button.connect('clicked', onClicked);
        return button;
    }

    _copyLink(link) {
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, link);
        this.menu.close();
        Main.osdWindowManager.showAll(Gio.ThemedIcon.new('edit-copy-symbolic'), 'Enlace copiado', null, null);
    }

    _avatars(attendees) {
        const {shown, more} = avatarRow(attendees);
        const box = hbox({style_class: 'proxima-avatars', y_align: Clutter.ActorAlign.CENTER});
        const bubble = (text, color, i, accessible) => {
            const b = new St.Bin({
                style_class: color ? 'proxima-avatar' : 'proxima-avatar proxima-avatar-more',
                child: new St.Label({text, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER}),
                accessible_name: accessible,
                // Se solapan un poco, como en la maqueta.
                translation_x: -6 * i,
            });
            if (color)
                b.set_style(`background-color: ${color};`);
            box.add_child(b);
        };
        shown.forEach((a, i) => bubble(a.initials, a.color, i, a.name));
        if (more > 0)
            bubble(`+${more}`, null, shown.length, `y ${more} más`);
        return box;
    }

    _buildCard(e, now) {
        const card = vbox({style_class: 'proxima-card'});

        const head = hbox({style_class: 'proxima-card-head'});
        const cardTitle = label(cardLabel(e, now).toLocaleUpperCase(), 'proxima-card-label', {x_expand: true});
        head.add_child(cardTitle);
        const chipText = e.service ?? e.place;
        if (chipText) {
            const chip = hbox({style_class: 'proxima-chip', y_align: Clutter.ActorAlign.CENTER});
            chip.add_child(new St.Icon({
                icon_name: e.service ? 'camera-video-symbolic' : 'mark-location-symbolic', icon_size: 13,
            }));
            chip.add_child(label(truncate(chipText, 24), null));
            head.add_child(chip);
        }
        card.add_child(head);

        const title = label(truncate(e.title, CARD_TITLE_MAX), 'proxima-card-title');
        title.clutter_text.line_wrap = true;
        title.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        title.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        card.add_child(title);
        const offset = dayOffset(e.start, now);
        const when = offset === 0 ? timeRange(e) : `${dayLabel(offset, e.start)}, ${timeRange(e)}`;
        card.add_child(label(when, 'proxima-muted'));

        if (e.attendees?.length || e.calendar) {
            const people = hbox({style_class: 'proxima-card-people'});
            const avatars = this._avatars(e.attendees ?? []);
            avatars.x_expand = true;
            people.add_child(avatars);
            if (e.calendar) {
                const cal = hbox({style_class: 'proxima-calendar', y_align: Clutter.ActorAlign.CENTER});
                const dot = new St.Widget({style_class: 'proxima-cal-dot', y_align: Clutter.ActorAlign.CENTER});
                if (e.color)
                    dot.set_style(`background-color: ${e.color};`);
                cal.add_child(dot);
                cal.add_child(label(truncate(e.calendar, 24), 'proxima-muted'));
                people.add_child(cal);
            }
            card.add_child(people);
        }

        const actions = hbox({style_class: 'proxima-card-actions'});
        if (e.link) {
            const joinBox = hbox({x_align: Clutter.ActorAlign.CENTER, style_class: 'proxima-join-content'});
            joinBox.add_child(new St.Icon({icon_name: 'camera-video-symbolic', icon_size: 16}));
            joinBox.add_child(label('Unirse a la reunión', null));
            const join = new St.Button({style_class: 'proxima-join-button', child: joinBox, x_expand: true, can_focus: true});
            join.connect('clicked', () => {
                this.menu.close();
                openUri(e.link);
            });
            actions.add_child(join);
            actions.add_child(this._iconButton('edit-copy-symbolic', 'Copiar enlace', () => this._copyLink(e.link)));
        } else {
            actions.add_child(new St.Widget({x_expand: true}));
        }
        if (calendarApp()) {
            actions.add_child(this._iconButton('x-office-calendar-symbolic', 'Abrir en Calendario', () => {
                this.menu.close();
                openInCalendar(e);
            }));
        }
        if (actions.get_n_children() > 1 || e.link)
            card.add_child(actions);

        this._addPlain(card, 'proxima-card-item');
        return cardTitle;
    }

    _buildTimeline(tl) {
        const box = vbox({style_class: 'proxima-day'});
        const head = hbox();
        head.add_child(label(tl.label, 'proxima-muted proxima-small', {x_expand: true}));
        const free = label(tl.free.text, tl.free.busy ? 'proxima-muted proxima-small' : 'proxima-free');
        head.add_child(free);
        box.add_child(head);

        const layout = new TimelineLayout();
        const track = new St.Widget({style_class: 'proxima-track', layout_manager: layout, x_expand: true});
        for (const b of tl.blocks) {
            const block = new St.Widget({style_class: 'proxima-block'});
            if (b.color)
                block.set_style(`background-color: ${b.color};`);
            track.add_child(block);
            layout.items.push({actor: block, left: b.left, width: b.width});
        }
        const mark = new St.Widget({style_class: 'proxima-now', visible: tl.now !== null});
        track.add_child(mark);
        const markItem = {actor: mark, left: tl.now ?? 0, px: 2, overhang: 4};
        layout.items.push(markItem);
        box.add_child(track);

        this._addPlain(box, 'proxima-day-item');
        return {free, mark, markItem, layout};
    }

    _addRow(e, events, i) {
        const item = new PopupMenu.PopupBaseMenuItem({style_class: 'proxima-row'});
        const bar = new St.Widget({style_class: 'proxima-row-bar', y_align: Clutter.ActorAlign.CENTER});
        if (e.color)
            bar.set_style(`background-color: ${e.color};`);
        item.add_child(bar);
        item.add_child(label(hhmm(e.start), 'proxima-row-time'));

        const title = label(!e.link && e.place ? `${e.title} · ${e.place}` : e.title, 'proxima-row-title', {x_expand: true});
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        item.add_child(title);
        item.label_actor = title;

        if (isFollowing(events, i))
            item.add_child(label('Seguida', 'proxima-badge'));
        const kind = e.link ? 'camera-video-symbolic' : e.place ? 'mark-location-symbolic' : null;
        if (kind) {
            item.add_child(new St.Icon({
                icon_name: kind, icon_size: 15, style_class: 'proxima-row-icon', y_align: Clutter.ActorAlign.CENTER,
                accessible_name: e.link ? 'Videollamada' : 'Presencial',
            }));
        }
        // Con enlace, el clic entra en la llamada; sin él, abre el evento en Calendario.
        item.connect('activate', () => (e.link ? openUri(e.link) : openInCalendar(e)));
        this.menu.addMenuItem(item);
    }

    _addFooter() {
        const foot = vbox({style_class: 'proxima-foot'});
        foot.add_child(new St.Widget({style_class: 'proxima-hline', x_expand: true}));
        const row = hbox({style_class: 'proxima-foot-row'});
        const app = calendarApp();
        if (app) {
            const open = new St.Button({
                style_class: 'proxima-link-button', label: 'Abrir Calendario', can_focus: true,
                x_align: Clutter.ActorAlign.START,
            });
            open.connect('clicked', () => {
                this.menu.close();
                app.activate();
            });
            row.add_child(open);
        }
        row.add_child(new St.Widget({x_expand: true}));
        // Mientras EDS sincroniza tras abrir el menú; no bloquea nada.
        const sync = label('Actualizando…', 'proxima-muted proxima-small proxima-syncing',
            {visible: this._syncing});
        sync.connect('destroy', () => {
            if (this._syncLabel === sync)
                this._syncLabel = null;
        });
        this._syncLabel = sync;
        row.add_child(sync);
        this._addSettingsButton(row);
        if (row.get_n_children() > 1) {
            foot.add_child(row);
            this._addPlain(foot, 'proxima-foot-item');
        }
    }

    _addSettingsButton(row) {
        row.add_child(this._iconButton('emblem-system-symbolic', 'Ajustes de Proxima', () => {
            this.menu.close();
            this._extension.openPreferences();
        }));
    }

    _menuKey(state, events) {
        const e = events[state.card];
        return `${state.card}:${e?.uid}:${e?.start}:${events.length}:${state.kind}`;
    }

    _rebuildMenu() {
        this.menu.removeAll();
        this._live = null;
        const now = nowSecs();

        if (!this._loaded) {
            if (this._error) {
                this._addInfo('No se pudieron leer los calendarios');
                this._addInfo(this._error);
            } else {
                this._addInfo('Cargando reuniones…');
            }
            this._addFooter();
            return;
        }

        const events = this._visibleEvents(now);
        const state = this._state(now);

        if (this._calendars === 0 && this._hidden > 0) {
            this._addInfo('Todos los calendarios están ocultos en Ajustes…', () => {
                this.menu.close();
                this._extension.openPreferences();
            });
        } else if (this._calendars === 0) {
            this._addInfo('No hay calendarios. Añade tu cuenta en Cuentas en línea…', () => {
                try {
                    GLib.spawn_command_line_async('gnome-control-center online-accounts');
                } catch (e) {
                    Main.notifyError('Proxima', `No se pudo abrir Configuración: ${e.message}`);
                }
            });
        }

        const live = {key: this._menuKey(state, events), cardLabel: null, cardEvent: null, timeline: null};
        if (state.card >= 0) {
            live.cardEvent = events[state.card];
            live.cardLabel = this._buildCard(live.cardEvent, now);
        }

        const tl = dayTimeline(this._events, now);
        if (tl)
            live.timeline = this._buildTimeline(tl);

        for (const group of groupByDay(events, now, state.card)) {
            const head = label(dayLabel(group.offset, group.events[0].start).toLocaleUpperCase(), 'proxima-day-head');
            this._addPlain(head, 'proxima-head-item');
            group.indices.forEach(i => this._addRow(events[i], events, i));
        }

        if (events.length === 0)
            this._addInfo('Sin reuniones en los próximos 7 días');
        if (this._error)
            this._addInfo('No se pudo actualizar; se muestran los últimos datos');
        else if (this._failedSources > 0)
            this._addInfo(`${this._failedSources} calendario(s) no se pudieron leer`);

        this._addFooter();
        this._live = live;
    }

    /** Con el menú abierto, lo que depende del minuto sigue al reloj sin rehacer el menú. */
    _refreshMenu(now) {
        const live = this._live;
        if (!live)
            return;
        const events = this._visibleEvents(now);
        if (this._menuKey(this._state(now), events) !== live.key) {
            this._rebuildMenu();
            return;
        }
        if (live.cardLabel)
            live.cardLabel.text = cardLabel(live.cardEvent, now).toLocaleUpperCase();
        const tl = dayTimeline(this._events, now);
        if (live.timeline && tl) {
            const {free, mark, markItem, layout} = live.timeline;
            free.text = tl.free.text;
            free.style_class = tl.free.busy ? 'proxima-muted proxima-small' : 'proxima-free';
            mark.visible = tl.now !== null;
            markItem.left = tl.now ?? 0;
            layout.layout_changed();
        }
    }
});

export default class ProximaExtension extends Extension {
    enable() {
        this._settings = this.getSettings(SCHEMA_ID);
        this.sentReminders ??= new Set();
        this._indicator = new ProximaIndicator(this, this._settings);
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, 'right');
        Main.wm.addKeybinding(SHORTCUT_KEY, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this._indicator?.joinShortcut());
    }

    disable() {
        Main.wm.removeKeybinding(SHORTCUT_KEY);
        // destroy() quita los avisos y deja No molestar como estaba.
        this._indicator?.destroy();
        this._indicator = null;
        this._settings = null;
    }
}
