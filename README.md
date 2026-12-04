# Proxima para GNOME

[![Tests](https://github.com/devck-fkpi/proxima-gnome/actions/workflows/tests.yml/badge.svg)](https://github.com/devck-fkpi/proxima-gnome/actions/workflows/tests.yml)

Tu próxima reunión en la barra superior de GNOME Shell, con cuenta atrás y unión en un clic.

![La próxima reunión y su cuenta atrás en la barra superior](docs/barra.png)

<img src="docs/menu.png" alt="Menú con la próxima reunión y las de los próximos días" width="480">

*Capturas con datos ficticios.*

Es una extensión de GNOME Shell que no habla con Google ni con ningún servidor: lee los calendarios que GNOME ya sincroniza desde **Cuentas en línea**. No hay tokens, OAuth ni configuración.

## Qué hace

- **Barra superior:** el título de la próxima reunión y cuánto falta: `Daily en 52 min`, `Revisión en 1 h 8 min`, `Formación en 2 d 1 h`. Los títulos largos se cortan a 28 caracteres.
- **Unirse en un clic:** durante los primeros 5 minutos de una reunión con enlace, la barra muestra `Unirse - …` y el clic abre la llamada directamente. Después vuelve a abrir el menú (`Ahora - …`).
- **Menú:** la próxima reunión arriba, con «Unirse a la reunión», y debajo las de los próximos 7 días agrupadas por día (máximo 12). Cada reunión lleva el color de su calendario. Un clic en ella abre la llamada y el botón de la derecha copia el enlace.
- **Enlaces reconocidos:** Zoom, Google Meet, Microsoft Teams, Webex y Whereby. Se buscan en la URL del evento, la ubicación y la descripción, en ese orden.
- **Filtros:** fuera los eventos de todo el día, los cancelados y los que has rechazado. Si la misma invitación llega por dos cuentas, sale una sola vez.

## Requisitos

- **GNOME Shell 45 a 50.** Probada en GNOME Shell 50 (Fedora 44, Wayland).
- **`gjs` y Evolution Data Server con su introspección.** En Fedora vienen con GNOME. En Debian y Ubuntu puede hacer falta `sudo apt install gjs gir1.2-ecal-2.0 gir1.2-edataserver-1.2`.
- **Tu cuenta en Configuración → Cuentas en línea, con «Calendario» activado.** Admite varias cuentas.

## Instalación

```sh
gh repo clone devck-fkpi/proxima-gnome
cd proxima-gnome
./install.sh --enable
```

Después, **cierra sesión y vuelve a entrar una vez.** En Wayland, GNOME Shell solo descubre extensiones nuevas al iniciar sesión. Mientras tanto, la sesión en marcha no la carga ni se ve afectada.

`install.sh` copia la extensión a `~/.local/share/gnome-shell/extensions/proxima@fitness-kpi.com` y comprueba que llega a tus calendarios, sin mostrar ninguna reunión. Con `--enable` la deja activada para el próximo inicio de sesión. Si la instalas sin `--enable`, actívala al volver a entrar:

```sh
gnome-extensions enable proxima@fitness-kpi.com
```

## Actualización

```sh
git pull
./install.sh
```

La activación se conserva. GNOME Shell mantiene en memoria el código que cargó al iniciar sesión, así que la versión nueva entra en funcionamiento al cerrar sesión y volver a entrar.

## Desinstalación

```sh
gnome-extensions disable proxima@fitness-kpi.com
rm -rf ~/.local/share/gnome-shell/extensions/proxima@fitness-kpi.com
```

`disable` la quita de la barra al momento, sin cerrar sesión.

## Cómo funciona

```
gnome-shell ── extension.js ──(subproceso)──> gjs helper/proxima-helper.js ──> Evolution Data Server
                 barra y menú  <──── JSON ────  lee, filtra y ordena              (Cuentas en línea)
```

La extensión lanza cada 5 minutos, y al abrir el menú si los datos tienen más de 30 s, un **helper** en gjs. El helper abre con libecal los calendarios activos de Evolution Data Server (los mismos que muestra Calendario de GNOME), expande los eventos periódicos de los próximos 7 días, aplica los filtros y devuelve un JSON. La cuenta atrás se recalcula, sin volver a leer nada, en el mismo instante en que cambia el minuto del reloj de la barra: los minutos que faltan son siempre el minuto de inicio menos el que marca el reloj.

libecal nunca se carga dentro de gnome-shell. En Wayland, si gnome-shell falla, se cae la sesión entera; si EDS se cuelga o libecal falla, solo cae el helper. La extensión lo lanza sin bloquear, lo mata si tarda más de 45 s y lo cancela al desactivarse.

### Por qué no `org.gnome.Shell.CalendarServer`

Es lo que usa el calendario de la barra superior, pero no basta:

- Solo da identificador, título, inicio y fin. No hay ubicación ni descripción (de ahí salen los enlaces), ni asistentes, estado o color, así que no se pueden filtrar los cancelados ni los rechazados.
- Su rango de fechas (`SetTimeRange`) es compartido con el calendario de la propia shell: cambiarlo desde una extensión le movería el rango a ese calendario.

Evolution Data Server sí tiene todo: URL, ubicación, descripción, estado, tu respuesta a cada invitación, el correo de cada cuenta y el color de cada calendario.

## Solución de problemas

**No aparece en la barra después de instalarla.** Hay que cerrar sesión y volver a entrar una vez; en Wayland no hay otra forma de que GNOME Shell la descubra. Comprueba después que está activada con `gnome-extensions info proxima@fitness-kpi.com` y que las extensiones de usuario no están desactivadas en la app Extensiones.

**Pone «Sin reuniones» y sí tengo.**
- Comprueba que tu cuenta tiene «Calendario» activado en Configuración → Cuentas en línea.
- Si acabas de añadir la cuenta, abre Calendario de GNOME una vez para que Evolution Data Server sincronice. Proxima ve lo mismo que ve Calendario.
- Solo se leen los calendarios marcados en Calendario de GNOME (o Evolution).
- Para ver qué lee el helper: `gjs -m ~/.local/share/gnome-shell/extensions/proxima@fitness-kpi.com/helper/proxima-helper.js`.

**No salen los calendarios compartidos de Google.** Google solo sincroniza los que están activados en [calendar.google.com/calendar/syncselect](https://calendar.google.com/calendar/syncselect). Actívalos ahí y espera a la siguiente sincronización.

**Sale una reunión que he rechazado.** El rechazo se reconoce comparando tu respuesta con el correo de la cuenta del calendario. En calendarios locales, sin cuenta, no se puede saber.

**Pone «Calendario no disponible».** El helper no ha podido leer Evolution Data Server. El motivo aparece en el menú y en el registro: `journalctl --user -b -g Proxima`.

**He actualizado y no veo los cambios.** Cierra sesión y vuelve a entrar: la shell sigue usando el código de la versión que cargó.

## Desarrollo

```
extension/
  extension.js              indicador, menú y gestión del helper
  lib/logic.js              lógica pura: enlaces, cuenta atrás, truncado, filtros, deduplicado
  helper/proxima-helper.js  lee Evolution Data Server y devuelve JSON
  metadata.json, stylesheet.css
tests/
  logic.test.js             tests de la lógica pura
  fixtures/events.json      reuniones ficticias
  nested/                   shell aislada para probar la extensión
install.sh
```

### Tests

```sh
gjs -m tests/logic.test.js
```

No necesitan GNOME Shell. Cubren la detección de enlaces, la cuenta atrás, el truncado, los filtros, el deduplicado, el texto de la barra y la agrupación por días. Se ejecutan en GitHub Actions en cada push a `main` y en cada pull request.

### Helper a mano

```sh
gjs -m extension/helper/proxima-helper.js                                              # tus calendarios
PROXIMA_FIXTURE=tests/fixtures/events.json gjs -m extension/helper/proxima-helper.js   # reuniones ficticias
```

Dos detalles del helper que conviene no tocar:

- Al terminar libera el registro de fuentes de EDS a mano. Si no, gjs muere con SIGSEGV al recoger basura al salir.
- El estado del evento y la respuesta a la invitación se leen como texto. Los getters tipados de libical lanzan una excepción si la propiedad no existe, y una excepción dentro de `generate_instances_sync` corta la lectura del calendario entero sin avisar.

### Probar la extensión sin tocar tu sesión

```sh
tests/nested/run-nested.sh /tmp/proxima-nested
```

Lanza una GNOME Shell headless con su propio bus D-Bus, HOME, dconf y `XDG_RUNTIME_DIR`, las reuniones ficticias de `tests/fixtures/events.json` y un modo de sesión `proxima-test` sin agentes de polkit ni de red ni automontaje. Las URLs que abriría la extensión se apuntan en `/tmp/proxima-nested/opened-urls.txt` en vez de abrir el navegador, y el registro queda en `/tmp/proxima-nested/shell.log`. Desde otra terminal:

```sh
tests/nested/drive.sh /tmp/proxima-nested info               # estado de la extensión
tests/nested/drive.sh /tmp/proxima-nested screenshot menu.png
tests/nested/drive.sh /tmp/proxima-nested click 1000 16      # clic real en esas coordenadas
tests/nested/drive.sh /tmp/proxima-nested eval 'Main.panel.statusArea["proxima@fitness-kpi.com"]._label.text'
```

Se para con `pkill -f '^gnome-shell --headless --no-x11 --mode=proxima-test'`.

## Créditos

Inspirado en [Proxima](https://github.com/fitnesskpi/proxima), la app de barra de menús de macOS de fitnesskpi.

## Licencia

[MIT](LICENSE) © 2026 devck-fkpi
