# Cambios

El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones, [SemVer](https://semver.org/lang/es/).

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
