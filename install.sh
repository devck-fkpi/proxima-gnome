#!/usr/bin/env bash
# Instala Proxima en ~/.local/share/gnome-shell/extensions/<uuid>.
#
#   ./install.sh            # solo copia los ficheros
#   ./install.sh --enable   # además la deja activada para el próximo inicio de sesión
set -euo pipefail

repo=$(cd "$(dirname "$0")" && pwd)
uuid=$(sed -n 's/.*"uuid": *"\([^"]*\)".*/\1/p' "$repo/extension/metadata.json")
dest="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$uuid"

enable=false
case "${1:-}" in
"") ;;
--enable) enable=true ;;
*)
    echo "Uso: $0 [--enable]" >&2
    exit 2
    ;;
esac

if ! command -v glib-compile-schemas > /dev/null; then
    echo "Falta glib-compile-schemas (sudo dnf install glib2)." >&2
    exit 1
fi
if ! command -v gjs > /dev/null; then
    echo "Falta gjs (sudo dnf install gjs)." >&2
    exit 1
fi
if ! gjs -c "imports.gi.versions.ECal = '2.0'; imports.gi.versions.EDataServer = '1.2'; imports.gi.ECal; imports.gi.EDataServer;" 2> /dev/null; then
    echo "Faltan las bibliotecas de Evolution Data Server para gjs (sudo dnf install evolution-data-server)." >&2
    exit 1
fi

rm -rf "$dest"
mkdir -p "$dest"
cp -r "$repo/extension/." "$dest/"
glib-compile-schemas "$dest/schemas"
echo "Instalada en $dest"

# Prueba rápida del helper: dice si llega a los calendarios, sin enseñar ninguna reunión.
if out=$(gjs -m "$dest/helper/proxima-helper.js" 2> /dev/null); then
    echo "$out" | gjs -c '
        const d = JSON.parse(new TextDecoder().decode(imports.gi.GLib.IOChannel.unix_new(0).read_to_end()[1]));
        print(`Calendarios leídos: ${d.calendars}. Reuniones en los próximos 7 días: ${d.events.length}.`);
        if (d.failedSources) print(`Aviso: ${d.failedSources} calendario(s) no se pudieron abrir.`);
        if (d.calendars === 0) print("No hay calendarios: añade tu cuenta en Configuración > Cuentas en línea.");'
else
    echo "Aviso: el helper no ha podido leer los calendarios. Prueba: gjs -m \"$dest/helper/proxima-helper.js\"" >&2
fi

if $enable; then
    # La sesión en marcha ignora un UUID que aún no ha cargado: esto solo surte efecto al
    # volver a entrar.
    current=$(gsettings get org.gnome.shell enabled-extensions)
    updated=$(python3 -c '
import ast, sys
uuid, cur = sys.argv[1], sys.argv[2].removeprefix("@as ")
items = ast.literal_eval(cur)
if uuid not in items:
    items.append(uuid)
print(str(items))' "$uuid" "$current")
    gsettings set org.gnome.shell enabled-extensions "$updated"
    echo "Activada para el próximo inicio de sesión."
fi

if [ "$(gsettings get org.gnome.shell disable-user-extensions)" = "true" ]; then
    echo "Ojo: las extensiones de usuario están desactivadas (Extensiones > Extensiones de usuario)."
fi

already_enabled=false
if gsettings get org.gnome.shell enabled-extensions | grep -qF "'$uuid'"; then
    already_enabled=true
fi

echo
if $already_enabled && ! $enable; then
    # Actualización: la activación se conserva y la shell en marcha sigue con el código
    # que cargó al iniciar sesión.
    echo "Ya estaba activada. La versión nueva se carga al cerrar sesión y volver a entrar."
else
    echo "En Wayland, GNOME Shell solo descubre extensiones nuevas al iniciar sesión."
    echo "Cierra sesión y vuelve a entrar una vez."
    if ! $already_enabled; then
        echo "Después actívala con:  gnome-extensions enable $uuid"
    fi
fi
echo
echo "Si algo falla:  journalctl --user -b -g Proxima"
