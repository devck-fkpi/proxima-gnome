#!/usr/bin/env bash
# Lanza una GNOME Shell headless y aislada con Proxima instalada, para probar sin tocar la
# sesión real: bus D-Bus propio, HOME/XDG/dconf propios y XDG_RUNTIME_DIR propio. El modo de
# sesión proxima-test hereda de «user» pero sin componentes (sin agente de polkit, de red ni
# automontaje), que son lo único que hablaría con el bus de sistema.
#
#   tests/nested/run-nested.sh [directorio]      # por defecto, uno nuevo en /tmp
#
# Variables:
#   PROXIMA_FIXTURE   eventos ficticios (por defecto tests/fixtures/events.json). Con
#                     PROXIMA_FIXTURE= vacío el helper lee EDS, pero desde este bus aislado
#                     arrancaría otro EDS sobre los mismos datos: no lo hagas.
#
# Deja en el directorio: bus (dirección D-Bus), shell.log, opened-urls.txt (lo que la
# extensión haya intentado abrir; un navegador falso lo apunta ahí) y helper-runs.txt (una
# línea por ejecución del helper: «read» o «refresh»). Se para con Ctrl+C o matando el
# proceso de gnome-shell.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
T=${1:-$(mktemp -d -t proxima-nested.XXXXXX)}
mkdir -p "$T"
T=$(cd "$T" && pwd)
uuid=$(sed -n 's/.*"uuid": *"\([^"]*\)".*/\1/p' "$repo/extension/metadata.json")

mkdir -p "$T"/{home,config,data,cache,state,run,sysdata/gnome-shell/modes,data/applications}
chmod 700 "$T/run"
ext="$T/data/gnome-shell/extensions"
rm -rf "$ext"
mkdir -p "$ext"
cp -r "$repo/extension" "$ext/$uuid"
glib-compile-schemas --strict "$ext/$uuid/schemas"
cp -r "$here/harness@proxima.test" "$ext/"
cp "$here/modes/proxima-test.json" "$T/sysdata/gnome-shell/modes/"

# Navegador falso: apunta las URLs en vez de abrir nada (sin «%» en Exec: son códigos de campo).
cat > "$T/data/applications/proxima-fake-browser.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Navegador falso de Proxima
Exec=sh -c 'echo "\$1" >> "$T/opened-urls.txt"' sh %u
MimeType=x-scheme-handler/https;x-scheme-handler/http;
NoDisplay=true
EOF
cat > "$T/config/mimeapps.list" <<EOF
[Default Applications]
x-scheme-handler/https=proxima-fake-browser.desktop
x-scheme-handler/http=proxima-fake-browser.desktop
EOF
: > "$T/opened-urls.txt"
: > "$T/helper-runs.txt"

export HOME="$T/home"
export XDG_CONFIG_HOME="$T/config"
export XDG_DATA_HOME="$T/data"
export XDG_CACHE_HOME="$T/cache"
export XDG_STATE_HOME="$T/state"
export XDG_RUNTIME_DIR="$T/run"
export XDG_DATA_DIRS="$T/sysdata:${XDG_DATA_DIRS:-/usr/local/share:/usr/share}"
export XDG_CURRENT_DESKTOP=GNOME
export PROXIMA_FIXTURE=${PROXIMA_FIXTURE-$repo/tests/fixtures/events.json}
export PROXIMA_NESTED_DIR="$T"
export PROXIMA_HELPER_LOG="$T/helper-runs.txt"
export PROXIMA_UUID="$uuid"
unset WAYLAND_DISPLAY DISPLAY DBUS_SESSION_BUS_ADDRESS GNOME_SETUP_DISPLAY

echo "Directorio de la shell aislada: $T"
exec dbus-run-session -- bash -c '
    set -e
    echo "$DBUS_SESSION_BUS_ADDRESS" > "$PROXIMA_NESTED_DIR/bus"
    gsettings set org.gnome.shell enabled-extensions "[\"$PROXIMA_UUID\", \"harness@proxima.test\"]"
    gsettings set org.gnome.shell disable-user-extensions false
    gsettings set org.gnome.shell welcome-dialog-last-shown-version "999"
    exec gnome-shell --headless --no-x11 --mode=proxima-test \
        --virtual-monitor 1280x720 --wayland-display proxima-nested \
        > "$PROXIMA_NESTED_DIR/shell.log" 2>&1
'
