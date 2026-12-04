// Ventana de ajustes de Proxima. Corre en el proceso de la app Extensiones, fuera de gnome-shell.
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const FORMATS = [
    ['auto', 'Automático'],
    ['compact', 'Compacto'],
    ['full', 'Completo'],
];

const NOTIFY_MINUTES = [
    [0, 'Sin aviso'],
    [1, '1 minuto'],
    [2, '2 minutos'],
    [5, '5 minutos'],
    [10, '10 minutos'],
];

// Desplegable atado a una clave: options es una lista de [valor, texto]. Un valor guardado que
// no está en la lista (p. ej. 3 minutos puesto a mano con gsettings) se enseña como el más
// cercano sin reescribir la clave.
function comboRow(settings, key, title, subtitle, options, read, write) {
    const row = new Adw.ComboRow({
        title,
        subtitle,
        model: Gtk.StringList.new(options.map(([, label]) => label)),
    });
    let syncing = false;
    const sync = () => {
        const value = read(settings, key);
        let best = options.findIndex(([v]) => v === value);
        if (best < 0 && typeof value === 'number') {
            const distance = i => Math.abs(options[i][0] - value);
            best = options.reduce((b, _o, i) => (distance(i) < distance(b) ? i : b), 0);
        }
        syncing = true;
        row.selected = Math.max(best, 0);
        syncing = false;
    };
    sync();
    const id = settings.connect(`changed::${key}`, sync);
    row.connect('destroy', () => settings.disconnect(id));
    row.connect('notify::selected', () => {
        if (!syncing && row.selected !== Gtk.INVALID_LIST_POSITION)
            write(settings, key, options[row.selected][0]);
    });
    return row;
}

function switchRow(settings, key, title) {
    const row = new Adw.SwitchRow({title});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

// Punto de color del calendario, como en Calendario de GNOME.
function colorDot(color) {
    const rgba = new Gdk.RGBA();
    if (!color || !rgba.parse(color))
        rgba.parse('#9a9996');
    const dot = new Gtk.DrawingArea({
        content_width: 10,
        content_height: 10,
        valign: Gtk.Align.CENTER,
    });
    dot.set_draw_func((_area, cr, width, height) => {
        cr.setSourceRGBA(rgba.red, rgba.green, rgba.blue, rgba.alpha);
        cr.arc(width / 2, height / 2, Math.min(width, height) / 2, 0, 2 * Math.PI);
        cr.fill();
        cr.$dispose();
    });
    return dot;
}

// La lista sale del helper (`--sources`): los calendarios activos y marcados que lee la
// extensión, con su UID, nombre y color. Así prefs no carga Evolution Data Server.
function fillCalendars(group, settings, helperPath) {
    const placeholder = new Adw.ActionRow({title: 'Buscando calendarios…'});
    group.add(placeholder);

    const showMessage = (title, subtitle = '') => {
        placeholder.title = title;
        placeholder.subtitle = subtitle;
    };

    let proc;
    try {
        proc = Gio.Subprocess.new(['gjs', '-m', helperPath, '--sources'],
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    } catch (e) {
        showMessage('No se pudieron leer los calendarios', e.message);
        return;
    }
    proc.communicate_utf8_async(null, null, (_p, res) => {
        let sources;
        try {
            const [, stdout] = proc.communicate_utf8_finish(res);
            const data = JSON.parse(stdout);
            if (!data.ok)
                throw new Error(data.error ?? 'el helper no ha podido leer los calendarios');
            sources = data.sources;
        } catch (e) {
            showMessage('No se pudieron leer los calendarios', e.message);
            return;
        }
        if (sources.length === 0) {
            showMessage('No hay calendarios', 'Añade tu cuenta en Configuración › Cuentas en línea');
            return;
        }
        group.remove(placeholder);

        const switches = new Map();
        for (const {id, name, color} of sources) {
            const row = new Adw.SwitchRow({title: name});
            row.add_prefix(colorDot(color));
            row.connect('notify::active', () => {
                const hidden = settings.get_strv('hidden-calendars');
                const isHidden = hidden.includes(id);
                if (row.active && isHidden)
                    settings.set_strv('hidden-calendars', hidden.filter(u => u !== id));
                else if (!row.active && !isHidden)
                    settings.set_strv('hidden-calendars', [...hidden, id]);
            });
            group.add(row);
            switches.set(id, row);
        }

        const sync = () => {
            const hidden = settings.get_strv('hidden-calendars');
            for (const [id, row] of switches)
                row.active = !hidden.includes(id);
        };
        sync();
        const id = settings.connect('changed::hidden-calendars', sync);
        group.connect('destroy', () => settings.disconnect(id));
    });
}

// Diálogo que captura la combinación nueva. Esc cancela y Retroceso deja el atajo sin
// asignar, como en Configuración › Teclado.
function captureShortcut(parent, onDone) {
    const dialog = new Adw.Window({
        transient_for: parent,
        modal: true,
        default_width: 420,
        default_height: 320,
        title: 'Atajo',
    });
    const view = new Adw.ToolbarView();
    view.add_top_bar(new Adw.HeaderBar());
    view.set_content(new Adw.StatusPage({
        icon_name: 'preferences-desktop-keyboard-shortcuts-symbolic',
        title: 'Pulsa la combinación nueva',
        description: 'Esc para cancelar · Retroceso para quitar el atajo',
        css_classes: ['compact'],
    }));
    dialog.set_content(view);

    const keys = new Gtk.EventControllerKey();
    keys.connect('key-pressed', (_c, keyval, keycode, state) => {
        const mask = state & Gtk.accelerator_get_default_mod_mask() & ~Gdk.ModifierType.LOCK_MASK;
        const key = Gdk.keyval_to_lower(keyval);
        if (mask === 0 && key === Gdk.KEY_Escape) {
            dialog.close();
            return Gdk.EVENT_STOP;
        }
        if (mask === 0 && key === Gdk.KEY_BackSpace) {
            onDone(null);
            dialog.close();
            return Gdk.EVENT_STOP;
        }
        // Una tecla suelta (sin modificadores) solo vale si es de función: si no, se comería
        // esa letra en todo el escritorio.
        const isFunctionKey = key >= Gdk.KEY_F1 && key <= Gdk.KEY_F35;
        if (!Gtk.accelerator_valid(key, mask) || (mask === 0 && !isFunctionKey))
            return Gdk.EVENT_STOP;
        onDone(Gtk.accelerator_name_with_keycode(null, key, keycode, mask));
        dialog.close();
        return Gdk.EVENT_STOP;
    });
    dialog.add_controller(keys);
    dialog.present();
}

function shortcutRow(settings, key, title) {
    const row = new Adw.ActionRow({title, activatable: true});
    const label = new Gtk.ShortcutLabel({
        disabled_text: 'Sin atajo',
        valign: Gtk.Align.CENTER,
    });
    const reset = new Gtk.Button({
        icon_name: 'edit-undo-symbolic',
        tooltip_text: 'Restablecer',
        valign: Gtk.Align.CENTER,
        css_classes: ['flat'],
    });
    row.add_suffix(label);
    row.add_suffix(reset);

    const sync = () => {
        label.accelerator = settings.get_strv(key)[0] ?? '';
        reset.visible = settings.get_user_value(key) !== null;
    };
    sync();
    const id = settings.connect(`changed::${key}`, sync);
    row.connect('destroy', () => settings.disconnect(id));

    reset.connect('clicked', () => settings.reset(key));
    row.connect('activated', () => {
        captureShortcut(row.get_root(), accel => settings.set_strv(key, accel ? [accel] : []));
    });
    return row;
}

export default class ProximaPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;
        window.set_default_size(620, 760);

        const page = new Adw.PreferencesPage({
            title: 'Ajustes',
            icon_name: 'preferences-system-symbolic',
        });
        window.add(page);

        const bar = new Adw.PreferencesGroup({title: 'En la barra'});
        bar.add(comboRow(settings, 'panel-format', 'Formato',
            'Automático cambia según lo cerca que esté la reunión', FORMATS,
            (s, k) => s.get_string(k), (s, k, v) => s.set_string(k, v)));
        bar.add(switchRow(settings, 'show-when-empty', 'Mostrar cuando no hay reuniones'));
        bar.add(switchRow(settings, 'translucent-menu', 'Menú translúcido'));
        page.add(bar);

        const notices = new Adw.PreferencesGroup({title: 'Avisos'});
        notices.add(comboRow(settings, 'notify-before-minutes', 'Avisar antes de empezar', null,
            NOTIFY_MINUTES, (s, k) => s.get_int(k), (s, k, v) => s.set_int(k, v)));
        notices.add(switchRow(settings, 'notify-back-to-back', 'Avisar si hay otra justo detrás'));
        notices.add(switchRow(settings, 'dnd-during-meetings', 'No molestar durante las reuniones'));
        page.add(notices);

        const calendars = new Adw.PreferencesGroup({
            title: 'Calendarios',
            description: 'Salen de Cuentas en línea. Apagar uno aquí solo lo oculta en Proxima.',
        });
        fillCalendars(calendars, settings, `${this.path}/helper/proxima-helper.js`);
        page.add(calendars);

        const shortcuts = new Adw.PreferencesGroup({title: 'Atajos'});
        shortcuts.add(shortcutRow(settings, 'join-shortcut',
            'Unirse a la reunión en curso o la siguiente'));
        page.add(shortcuts);
    }
}
