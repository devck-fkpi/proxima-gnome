# Proxima para GNOME

[![Tests](https://github.com/devck-fkpi/proxima-gnome/actions/workflows/tests.yml/badge.svg)](https://github.com/devck-fkpi/proxima-gnome/actions/workflows/tests.yml)

Tu próxima reunión en la barra superior de GNOME Shell, con cuenta atrás y unión en un clic.

<img src="docs/barra.png" alt="La barra en sus ocho estados: con tiempo, se acerca, ya casi, empieza ya, en curso, seguidas, día libre y compacto" width="400">

<img src="docs/menu.png" alt="Menú con la tarjeta de la siguiente reunión, la línea del día y las reuniones por días" width="440">

*Capturas con datos ficticios.*

Es una extensión de GNOME Shell que no habla con Google ni con ningún servidor: lee los calendarios que GNOME ya sincroniza desde **Cuentas en línea**. No hay tokens, OAuth ni configuración.

## Qué hace

- **Barra superior:** cambia según lo cerca que esté la reunión. Los títulos largos se cortan a 28 caracteres.

  | Estado | Cuándo | Qué se ve |
  | --- | --- | --- |
  | Con tiempo | a más de 1 h, hoy | `Planificación · 16:30`, con icono de calendario |
  | Se acerca | de 60 a 11 min | `Planificación en 25 min`, con icono de alarma |
  | Ya casi | de 10 a 1 min | lo mismo en ámbar, con un punto |
  | Empieza ya | primeros 5 min, si tiene enlace | pastilla azul `Unirse · Planificación`: el clic abre la llamada |
  | En curso | durante la reunión | `Planificación · quedan 18 min` y una línea fina de progreso |
  | Seguidas | últimos 10 min, si otra empieza justo al acabar | `Termina 17:30 → Daily`, en ámbar |
  | Día libre | no quedan reuniones hoy | `Sin reuniones hoy`, apagado (o fuera de la barra, en Ajustes) |
  | Compacto | formato «Compacto» en Ajustes | solo el icono y el tiempo: `25 min` |

  La cuenta atrás va al minuto, en el mismo instante en que cambia el reloj de la barra. Tras unirse desde la barra, el clic vuelve a abrir el menú.
- **Menú:**
  - Arriba, la tarjeta de la siguiente reunión (o la que está en curso): cuánto falta, el servicio de la llamada, el título entero, `16:30 – 17:15 · 45 min`, las iniciales de los asistentes con `+N`, el calendario con su color, el botón «Unirse a la reunión» y dos más para copiar el enlace y abrirla en Calendario.
  - Debajo, el día en una línea: los bloques ocupados con el color de su calendario, la marca de ahora y el tiempo libre hasta la siguiente (`Libre 25 min`). Va de 9:00 a 19:00, o más si hace falta para que quepan las reuniones.
  - Después, las reuniones de los próximos 7 días agrupadas por día (máximo 12), con su color, la hora, `Seguida` si no hay respiro con la anterior e icono de videollamada o de presencial (con la sala). Un clic en una con enlace abre la llamada; en una sin enlace, la abre en Calendario.
  - Sigue el tema claro u oscuro del sistema y es translúcido.
- **Enlaces reconocidos:** Zoom, Google Meet, Microsoft Teams, Webex y Whereby. Se buscan en la URL del evento, la ubicación y la descripción, en ese orden. El nombre del servicio sale del enlace; no se usan logos.
- **Asistentes:** sin salas ni recursos, sin quienes han rechazado y sin repetidos. Iniciales como en GNOME: primera letra del nombre y del apellido, o del correo si no hay nombre.
- **Filtros:** fuera los eventos de todo el día, los cancelados y los que has rechazado. Si la misma invitación llega por dos cuentas, sale una sola vez.
- **Avisos:** una notificación de GNOME 1 minuto antes de empezar (o 2, 5 o 10), con «Unirse» y «Recordar en 2 min». Si una reunión tiene otra justo detrás, otra 5 minutos antes de acabar con «Unirse a la siguiente».
- **Atajo:** <kbd>Super</kbd>+<kbd>J</kbd> abre la llamada de la reunión en curso o de la siguiente, estés donde estés. Si estás a punto de acabar una con otra justo detrás, la de detrás.
- **No molestar en reuniones** (desactivado de serie): activa No molestar de GNOME al empezar una reunión y lo deja como estaba al acabar. Mientras está puesto, los avisos de Proxima se siguen viendo.

## Ajustes

Desde la app Extensiones o con el engranaje del menú. Los valores de serie dejan Proxima como sin ajustes.

<img src="docs/ajustes.png" alt="Ventana de ajustes de Proxima" width="440">

| Ajuste | De serie |
| --- | --- |
| Formato de la barra: Automático (los estados de arriba), Compacto (icono y tiempo) o Completo (título y cuenta atrás siempre) | Automático |
| Mostrar cuando no hay reuniones | sí |
| Menú translúcido | sí |
| Avisar antes de empezar | 1 minuto |
| Avisar si hay otra justo detrás | sí |
| No molestar durante las reuniones | no |
| Calendarios visibles (apagar uno solo lo oculta en Proxima, no en Calendario de GNOME) | todos |
| Atajo para unirse | <kbd>Super</kbd>+<kbd>J</kbd> |

## Requisitos

- **GNOME Shell 45 a 51.** Probada en GNOME Shell 51 (Fedora 45, Wayland) y antes en GNOME Shell 50 (Fedora 44).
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

`disable` la quita de la barra al momento, sin cerrar sesión, y deja No molestar como estaba. Para borrar también los ajustes:

```sh
dconf reset -f /org/gnome/shell/extensions/proxima/
```

## Cómo funciona

```
gnome-shell ── extension.js ──(subproceso)──> gjs helper/proxima-helper.js ──> Evolution Data Server
                 barra y menú  <──── JSON ────  lee, filtra y ordena              (Cuentas en línea)
```

La extensión lanza un **helper** en gjs cuando Evolution Data Server avisa de un cambio, al abrir el menú y, de respaldo, cada 15 minutos. Es el único subproceso y solo vive lo que dura cada lectura. El helper abre con libecal los calendarios activos de Evolution Data Server (los mismos que muestra Calendario de GNOME), expande los eventos periódicos desde el principio del día hasta dentro de 7 días, aplica los filtros y devuelve un JSON con título, horas, enlace, ubicación, asistentes, calendario y color. Las reuniones que ya han terminado hoy solo se usan para la línea del día. La cuenta atrás se recalcula, sin volver a leer nada, en el mismo instante en que cambia el minuto del reloj de la barra: los minutos que faltan son siempre el minuto de inicio menos el que marca el reloj.

libecal nunca se carga dentro de gnome-shell. En Wayland, si gnome-shell falla, se cae la sesión entera; si EDS se cuelga o libecal falla, solo cae el helper. La extensión lo lanza sin bloquear, lo mata si tarda más de 45 s y lo cancela al desactivarse.

### Reuniones nuevas al momento

Una reunión creada en Google tarda en salir por dos esperas: Evolution Data Server sincroniza cada calendario cada cierto tiempo (lo configura cada cuenta) y Proxima tenía que volver a leer. Las dos se acortan así:

- **Al abrir el menú**, Proxima pide a EDS que sincronice ya cada calendario visible (`--refresh`, que usa `e_cal_client_refresh`) y lee lo que tenga. Como mucho una vez por minuto, para no machacar a Google. Mientras tanto, el pie del menú dice «Actualizando…»; no bloquea nada.
- **Cuando EDS cambia algo**, por esa sincronización, por la suya periódica o porque has creado la reunión en Calendario de GNOME, Proxima se entera al instante y vuelve a leer. Los avisos se agrupan: lee 2 s después del último (como mucho a los 10 s), así que borrar o sincronizar varias cosas a la vez lanza el helper una sola vez.
- **El sondeo cada 15 minutos** queda solo de respaldo.

Para enterarse de los cambios, la extensión escucha en el bus de sesión la señal `PropertiesChanged` de la interfaz `org.gnome.evolution.dataserver.Calendar`. Cada calendario abierto en EDS publica ahí su propiedad `Revision`, que cambia con cada evento creado, modificado o borrado. Es una suscripción a una señal de D-Bus, sin procesos nuevos y sin libecal en la shell: en reposo no hay nada más en marcha que antes.

Se descartó vigilar con `Gio.FileMonitor` la caché de EDS (`~/.cache/evolution/calendar/<uid>/cache.db`): EDS la reescribe en cada sincronización aunque no traiga nada (claves de sincronización), así que el helper se lanzaría cada vez sin motivo; además los calendarios locales viven en otro sitio (`~/.local/share/evolution/calendar/system/calendar.ics`) y la ruta de cada uno habría que sacarla de EDS. `Revision`, en cambio, no se mueve si la sincronización no trae nada.

La sincronización pedida al abrir el menú se hace dentro de EDS, después de que el helper termine: necesita que el calendario siga abierto en EDS, y en GNOME lo tiene abierto el propio calendario de la barra (`gnome-shell-calendar-server`). Si no, entra con la siguiente sincronización periódica de EDS.

Medido en Fedora 44 (EDS 3.60, dos calendarios de Google y uno local): el helper tarda 0,13 s en leer y 0,5 s con `--refresh` (lee mientras EDS ya está sincronizando), con un pico de 54 MB en los dos casos, y termina. La sincronización con Google pedida así acaba en menos de 1 s.

### Por qué no `org.gnome.Shell.CalendarServer`

Es lo que usa el calendario de la barra superior, pero no basta:

- Solo da identificador, título, inicio y fin. No hay ubicación ni descripción (de ahí salen los enlaces), ni asistentes, estado o color, así que no se pueden filtrar los cancelados ni los rechazados.
- Su rango de fechas (`SetTimeRange`) es compartido con el calendario de la propia shell: cambiarlo desde una extensión le movería el rango a ese calendario.

Evolution Data Server sí tiene todo: URL, ubicación, descripción, estado, tu respuesta a cada invitación, el correo de cada cuenta y el color de cada calendario.

## Solución de problemas

**No aparece en la barra después de instalarla.** Hay que cerrar sesión y volver a entrar una vez; en Wayland no hay otra forma de que GNOME Shell la descubra. Comprueba después que está activada con `gnome-extensions info proxima@fitness-kpi.com` y que las extensiones de usuario no están desactivadas en la app Extensiones.

**Pone «Sin reuniones hoy» o el menú sale vacío, y sí tengo.**
- Comprueba que tu cuenta tiene «Calendario» activado en Configuración → Cuentas en línea.
- Si acabas de añadir la cuenta o de crear la reunión, abre el menú de Proxima: pide a Evolution Data Server que sincronice y la reunión sale en cuanto llega. Proxima ve lo mismo que ve Calendario.
- Solo se leen los calendarios marcados en Calendario de GNOME (o Evolution).
- Para ver qué lee el helper: `gjs -m ~/.local/share/gnome-shell/extensions/proxima@fitness-kpi.com/helper/proxima-helper.js`.

**No salen los calendarios compartidos de Google.** Google solo sincroniza los que están activados en [calendar.google.com/calendar/syncselect](https://calendar.google.com/calendar/syncselect). Actívalos ahí y espera a la siguiente sincronización.

**Sale una reunión que he rechazado.** El rechazo se reconoce comparando tu respuesta con el correo de la cuenta del calendario. En calendarios locales, sin cuenta, no se puede saber.

**Pone «Calendario no disponible».** El helper no ha podido leer Evolution Data Server. El motivo aparece en el menú y en el registro: `journalctl --user -b -g Proxima`.

**Se ha quedado No molestar puesto.** No debería: Proxima apunta el valor anterior en `~/.local/state/proxima-gnome/dnd-previous-banners` antes de activarlo y lo restaura al acabar la reunión, al desactivar la opción o la extensión, y al volver a cargarla si la shell se cayó a media reunión. Si aun así pasa, quítalo en el menú del reloj o con `gsettings set org.gnome.desktop.notifications show-banners true`, y avísanos.

**El atajo no hace nada.** Comprueba que <kbd>Super</kbd>+<kbd>J</kbd> no está asignado a otra cosa en Configuración → Teclado → Atajos de teclado, o cámbialo en los ajustes de Proxima. Si no hay ninguna reunión con enlace en curso ni más tarde, enseña «Ninguna reunión con enlace».

**He actualizado y no veo los cambios.** Cierra sesión y vuelve a entrar: la shell sigue usando el código de la versión que cargó.

## Desarrollo

```
extension/
  extension.js              indicador, menú, avisos, atajo, No molestar y gestión del helper
  prefs.js                  ventana de ajustes (Adw)
  schemas/                  esquema de GSettings (install.sh lo compila en el destino)
  lib/logic.js              lógica pura: estados de la barra, seguidas, línea del día, tiempo libre,
                            iniciales, enlaces, cuenta atrás, filtros y deduplicado
  helper/proxima-helper.js  lee Evolution Data Server y devuelve JSON (--hide UID, --sources, --refresh)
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

No necesitan GNOME Shell. Cubren los ocho estados de la barra, las reuniones seguidas, la línea del día y el tiempo libre, las iniciales y los asistentes, la detección de enlaces y del servicio, la cuenta atrás, el truncado, los filtros, el deduplicado, la agrupación por días, el límite de un refresco por minuto, qué señales de EDS cuentan como cambio y la agrupación de avisos (debounce). Se ejecutan en GitHub Actions en cada push a `main` y en cada pull request.

### Helper a mano

```sh
gjs -m extension/helper/proxima-helper.js                                              # tus calendarios
gjs -m extension/helper/proxima-helper.js --refresh                                    # pide sincronizar y lee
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

Cada ejecución del helper se apunta en `/tmp/proxima-nested/helper-runs.txt` (`read` o `refresh`). Para simular que EDS anuncia un cambio en la shell aislada, cambia `PROXIMA_FIXTURE` y emite la señal en su bus:

```sh
DBUS_SESSION_BUS_ADDRESS=$(cat /tmp/proxima-nested/bus) gdbus emit --session \
    --object-path /org/gnome/evolution/dataserver/Subprocess/1/2 \
    --signal org.freedesktop.DBus.Properties.PropertiesChanged \
    "'org.gnome.evolution.dataserver.Calendar'" "{'Revision': <'prueba'>}" "@as []"
```

Se para matando su proceso de gnome-shell. Si hay varias shells aisladas a la vez, mata solo la que tenga tu directorio en `PROXIMA_NESTED_DIR` (en `/proc/PID/environ`); `pkill -f '^gnome-shell --headless --no-x11 --mode=proxima-test'` las para todas.

## Créditos

Inspirado en [Proxima](https://github.com/fitnesskpi/proxima), la app de barra de menús de macOS de fitnesskpi.

## Licencia

[MIT](LICENSE) © 2026 devck-fkpi
