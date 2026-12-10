# Cambios

El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones, [SemVer](https://semver.org/lang/es/).

## 0.3.1 - 2026-12-10

### Cambiado

- Compatible con GNOME Shell 51. Probada en GNOME Shell 51.1 (Fedora 45) con la shell aislada: carga, barra, menú, avisos, atajo, No molestar y ajustes, sin errores en el registro.

### Corregido

- `tests/nested/drive.sh click` fallaba en GNOME 51, que quitó `Clutter.get_default_backend()`. Ahora saca el asiento del contexto del escenario y deja la llamada antigua para 45 y 46.

## 0.3.0 - 2026-12-04

### Añadido

- Al abrir el menú, Proxima pide a Evolution Data Server que sincronice ya los calendarios visibles, como mucho una vez por minuto, y enseña «Actualizando…» en el pie mientras tanto. Una reunión recién creada en Google sale sin esperar a la sincronización periódica.
- Proxima se entera al momento de los cambios en los calendarios (la señal `PropertiesChanged` de `Revision` que EDS publica en D-Bus) y vuelve a leer, con los avisos agrupados. Sin procesos nuevos ni libecal en la shell.
- El helper acepta `--refresh`.

### Cambiado

- El sondeo de respaldo pasa de 5 a 15 minutos.

## 0.2.0 - 2026-12-04

### Añadido

- Ajustes (desde Extensiones o el engranaje del menú): formato de la barra (Automático, Compacto o Completo), mostrar cuando no hay reuniones, menú translúcido, aviso antes de empezar, aviso de reunión seguida, No molestar durante las reuniones, calendarios visibles y atajo. Los valores de serie dejan Proxima como sin ajustes.
- Notificación antes de empezar (1 minuto de serie) con «Unirse» y «Recordar en 2 min», y 5 minutos antes de acabar una reunión con otra justo detrás, con «Unirse a la siguiente».
- Atajo <kbd>Super</kbd>+<kbd>J</kbd> para unirse a la reunión en curso o la siguiente.
- No molestar durante las reuniones (desactivado de serie). Se restaura siempre: al acabar la reunión, al apagar la opción o la extensión, y al volver a cargarla tras una caída de la shell.
- El helper acepta `--hide UID` para no abrir los calendarios ocultos y `--sources` para listar los calendarios en los ajustes.
- El helper da también la ubicación, los asistentes con nombre, el calendario y las reuniones ya terminadas hoy. Si un evento no tiene hora de fin, dura 30 min.

### Cambiado

- La barra cambia según lo cerca que esté la reunión: la hora si falta más de 1 h, cuenta atrás de 60 a 11 min, ámbar de 10 a 1 min, pastilla azul «Unirse · …» los primeros 5 min (el clic une), «quedan N min» con línea de progreso durante la reunión, «Termina HH:MM → …» si hay otra justo detrás y «Sin reuniones hoy» cuando no queda nada. Cada estado con su icono simbólico de Adwaita.
- Menú nuevo: tarjeta de la siguiente reunión (servicio, título entero, horas y duración, iniciales de los asistentes, calendario, «Unirse a la reunión», copiar enlace y abrir en Calendario), la línea del día con el tiempo libre, la lista por días con «Seguida» e icono de videollamada o presencial, y pie con «Abrir Calendario».
- El menú sigue el esquema claro u oscuro del sistema y es translúcido.
- Un clic en una reunión sin enlace la abre en Calendario.

### Corregido

- La cuenta atrás iba hasta 1-2 minutos por delante del reloj de la barra: se recalculaba cada 30 s sin alinearse con el cambio de minuto (y tras suspender, aún más tarde). Ahora se actualiza con el reloj de GNOME, a la vez que la barra, y cuenta por minutos del reloj.

## 0.1.0 - 2026-12-03

Primera versión.

### Añadido

- Extensión de GNOME Shell (ESM, GNOME 45 o posterior) con la próxima reunión y su cuenta atrás en la barra superior.
- `Unirse - …` durante los primeros 5 minutos de una reunión: el clic en la barra abre la llamada.
- Menú con la próxima reunión, «Unirse a la reunión» y los próximos 7 días agrupados por día (máximo 12), con el color de cada calendario y botón para copiar el enlace.
- Enlaces de Zoom, Google Meet, Teams, Webex y Whereby, buscados en la URL, la ubicación y la descripción del evento.
- Filtros: fuera los eventos de todo el día, los cancelados y los rechazados; una sola copia de las invitaciones repetidas entre cuentas.
- Helper en gjs que lee Evolution Data Server en un subproceso, con límite de 45 s.
- `install.sh` con prueba del helper y opción `--enable`.
- Tests de la lógica pura con `gjs -m tests/logic.test.js` y CI en GitHub Actions.
- Shell aislada para probar la extensión sin tocar la sesión (`tests/nested/`).
