# Proxima para GNOME

Tus próximas reuniones en la barra superior de GNOME Shell. Es la versión para GNOME de [fitnesskpi/proxima](https://github.com/fitnesskpi/proxima) (macOS): una extensión de GNOME Shell que no habla con Google ni con ningún servidor. Lee los calendarios que GNOME ya sincroniza desde Cuentas en línea. No hay tokens, OAuth ni configuración.

![Barra superior](docs/barra.png)

![Menú](docs/menu.png)

*(Capturas con datos ficticios.)*

## Qué hace

- **Barra superior:** título de la próxima reunión y cuenta atrás (`Reunión de equipo en 52 min`, `… en 1 d 19 h`). Los títulos se cortan a 28 caracteres.
- **Al empezar una reunión:** durante los primeros 5 minutos la barra muestra `Unirse - …` y el clic abre la llamada directamente. Después de ese clic vuelve a abrir el menú (`Ahora - …`).
- **Menú:** la próxima reunión arriba con «Unirse a la reunión» y debajo las de los próximos 7 días agrupadas por día (máximo 12), cada una con el color de su calendario. Clic en una reunión: abre la llamada. Botón de la derecha: copia el enlace.
- **Enlaces reconocidos:** Zoom, Google Meet, Teams, Webex y Whereby. Se buscan en la URL del evento, la ubicación y la descripción, en ese orden (y en el campo de conferencia de Google como último recurso).
- **Filtros:** oculta los eventos de todo el día, los cancelados y los que has rechazado. Si la misma invitación llega por dos cuentas, sale una sola vez.

## Requisitos

- GNOME Shell 45 o posterior (probada en GNOME Shell 50 sobre Fedora 44, Wayland).
- `gjs` y Evolution Data Server, que vienen con GNOME en Fedora.
- Tu cuenta en **Configuración → Cuentas en línea** con «Calendario» activado. Admite varias.

## Instalación

```sh
./install.sh --enable
```

Copia la extensión a `~/.local/share/gnome-shell/extensions/proxima@fitness-kpi.com`, comprueba que el helper llega a tus calendarios (sin mostrar ninguna reunión) y la deja activada para el próximo inicio de sesión.

**En Wayland hay que cerrar sesión y volver a entrar una vez:** GNOME Shell solo descubre extensiones nuevas al arrancar y en Wayland no se puede reiniciar sin cerrar la sesión. Mientras tanto, la sesión en marcha no la carga ni le afecta.

Sin `--enable`, solo copia los ficheros. Después de volver a entrar, se activa con:

```sh
gnome-extensions enable proxima@fitness-kpi.com
```

Para actualizar, vuelve a ejecutar `./install.sh` y cierra sesión otra vez (la shell guarda en memoria el código de la versión que cargó).

## Desinstalación

```sh
gnome-extensions disable proxima@fitness-kpi.com
rm -rf ~/.local/share/gnome-shell/extensions/proxima@fitness-kpi.com
```

`disable` la quita de la barra al momento. Los ficheros se pueden borrar sin cerrar sesión.

## A tener en cuenta

- **«Sin reuniones» con una cuenta recién añadida:** Evolution Data Server sincroniza cada cierto tiempo. Abre Calendario de GNOME una vez para forzarlo. Proxima ve lo mismo que ve el calendario de la barra superior.
- **Qué calendarios se leen:** los que están activados y marcados en Calendario de GNOME (o Evolution). Los calendarios compartidos de Google se activan en `calendar.google.com/calendar/syncselect`.
- **Rechazos:** se reconocen comparando tu respuesta con el correo de la cuenta del calendario. En calendarios locales (sin cuenta) no se puede saber y no se filtran.
- **Refresco:** la cuenta atrás se recalcula cada 30 s; los calendarios se releen cada 5 minutos y al abrir el menú si los datos tienen más de 30 s.
- **Registro:** `journalctl --user -b -g Proxima`.

## De dónde salen los datos

Antes de escribir nada se miró qué da cada fuente en GNOME 50:

- **`org.gnome.Shell.CalendarServer`** (lo que usa el calendario de la barra superior) solo emite `(id, título, inicio, fin, a{sv})` y el diccionario va vacío: no hay ubicación, descripción, asistentes, estado ni color, así que no se puede sacar el enlace ni filtrar cancelados o rechazados. Además su `SetTimeRange` es estado compartido con el calendario de la propia shell: cambiarlo desde una extensión le movería el rango a ese calendario.
- **Evolution Data Server con libecal** tiene todo: URL, ubicación, descripción, `X-GOOGLE-CONFERENCE`, `STATUS`, asistentes con su `PARTSTAT`, el correo de la cuenta (`cal-email-address`) y el color del calendario.

Por eso Proxima usa un **helper** (`extension/helper/proxima-helper.js`) que la extensión lanza como subproceso con `gjs -m`. El helper abre los calendarios activos con ECal, expande los eventos periódicos de los próximos 7 días, aplica los filtros y escribe un JSON por stdout. libecal nunca se carga dentro de gnome-shell: si EDS se cuelga o libecal falla, cae el helper y no la sesión. La extensión lo lanza de forma asíncrona, lo mata si tarda más de 45 s y lo cancela en `disable()`.

Se eligió gjs y no python3 para que el helper use el mismo módulo de lógica (`extension/lib/logic.js`) que la extensión y los tests. Cada lectura cuesta unos 0,15 s de CPU y unos 50 MB de memoria durante ese rato.

Dos detalles del helper que conviene no tocar:

- Al terminar libera el `ESourceRegistry` a mano y vacía el bucle principal. Si no, gjs recoge basura al salir, `source_registry_dispose` itera el bucle durante ese GC y el proceso muere con SIGSEGV.
- `STATUS` y `PARTSTAT` se leen como texto. Los getters tipados (`get_status()`) lanzan excepción en gjs cuando la propiedad no existe, y una excepción dentro del callback de `generate_instances_sync` corta la lectura del calendario entero sin avisar.

## Diferencias con el original

- No hay «Salir»: una extensión se quita con `gnome-extensions disable`. En su lugar, «Abrir Calendario» si está instalado.
- Si una invitación repetida entre cuentas está rechazada en alguna, se ocultan todas las copias (el original dependía de cuál llegaba primero).
- Al copiar un enlace aparece un aviso «Enlace copiado».
- Un evento sin título se muestra como «Sin título».

## Desarrollo

```
extension/
  extension.js          indicador, menú y gestión del helper
  lib/logic.js          lógica pura: enlaces, cuenta atrás, truncado, filtros, deduplicado
  helper/proxima-helper.js
  metadata.json, stylesheet.css
tests/
  logic.test.js         tests de la lógica pura
  fixtures/events.json  reuniones ficticias para PROXIMA_FIXTURE
  nested/               shell aislada para probar la extensión
install.sh
```

### Tests

```sh
gjs -m tests/logic.test.js
```

No necesitan GNOME Shell. Cubren la detección de enlaces, la cuenta atrás, el truncado, los filtros, el deduplicado, el texto de la barra y la agrupación por días.

### Helper a mano

```sh
gjs -m extension/helper/proxima-helper.js                                        # tus calendarios
PROXIMA_FIXTURE=tests/fixtures/events.json gjs -m extension/helper/proxima-helper.js   # datos ficticios
```

### Probar la extensión sin tocar tu sesión

En Wayland, si gnome-shell peta, se cae la sesión entera. Para probar cambios hay una shell headless aislada:

```sh
tests/nested/run-nested.sh /tmp/proxima-nested
```

Tiene su propio bus D-Bus, HOME, dconf y `XDG_RUNTIME_DIR`, usa los eventos ficticios de `tests/fixtures/events.json` y un modo de sesión `proxima-test` que hereda de «user» pero sin componentes (sin agente de polkit, de red ni automontaje), que son los que hablarían con el bus de sistema. Las URLs que abriría la extensión se apuntan en `/tmp/proxima-nested/opened-urls.txt` en vez de abrir un navegador, y el registro queda en `/tmp/proxima-nested/shell.log`. Con otra terminal:

```sh
tests/nested/drive.sh /tmp/proxima-nested info                 # estado de la extensión
tests/nested/drive.sh /tmp/proxima-nested screenshot menu.png
tests/nested/drive.sh /tmp/proxima-nested click 1000 16        # clic real en esas coordenadas
tests/nested/drive.sh /tmp/proxima-nested eval 'Main.panel.statusArea["proxima@fitness-kpi.com"]._label.text'
```

Se para matando su gnome-shell: `pkill -f '^gnome-shell --headless --no-x11 --mode=proxima-test'`. No hace falta `mutter-devkit` (en esta máquina no está instalado, así que `gnome-shell --devkit` no se ha probado).
