#!/usr/bin/env bash
# Maneja la shell aislada de run-nested.sh desde fuera, por su bus D-Bus propio.
#
#   tests/nested/drive.sh DIR eval 'JS'          # org.gnome.Shell.Eval (modo inseguro del arnés)
#   tests/nested/drive.sh DIR screenshot FICHERO.png
#   tests/nested/drive.sh DIR click X Y          # clic real con un puntero virtual de Clutter
#   tests/nested/drive.sh DIR info               # estado de la extensión
set -euo pipefail

T=$(cd "$1" && pwd)
cmd=$2
shift 2
DBUS_SESSION_BUS_ADDRESS=$(cat "$T/bus")
export DBUS_SESSION_BUS_ADDRESS
uuid=$(sed -n 's/.*"uuid": *"\([^"]*\)".*/\1/p' "$(dirname "$0")/../../extension/metadata.json")

shell_eval() {
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
        --method org.gnome.Shell.Eval "$1"
}

case $cmd in
eval)
    shell_eval "$1"
    ;;
screenshot)
    gdbus call --session --dest org.gnome.Shell.Screenshot --object-path /org/gnome/Shell/Screenshot \
        --method org.gnome.Shell.Screenshot.Screenshot false false "$(realpath -m "$1")"
    ;;
click)
    shell_eval "
        const Clutter = imports.gi.Clutter;
        // GNOME 51 quitó Clutter.get_default_backend(); el contexto del escenario existe desde 47.
        const backend = global.stage.get_context?.().get_backend() ?? Clutter.get_default_backend();
        const seat = backend.get_default_seat();
        globalThis.__proximaPointer ??= seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        const p = globalThis.__proximaPointer;
        const t = imports.gi.GLib.get_monotonic_time();
        p.notify_absolute_motion(t, $1, $2);
        p.notify_button(t, Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
        p.notify_button(t, Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
        'ok'"
    ;;
info)
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
        --method org.gnome.Shell.Extensions.GetExtensionInfo "$uuid"
    ;;
*)
    echo "Orden desconocida: $cmd" >&2
    exit 2
    ;;
esac
