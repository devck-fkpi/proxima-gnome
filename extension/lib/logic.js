// Lógica pura de Proxima: sin GNOME Shell ni GObject, para poder probarla con `gjs -m`.
// Porta el comportamiento de fitnesskpi/proxima (src/main.rs).

export const DAYS_AHEAD = 7;
export const MAX_EVENTS = 12;
export const TITLE_MAX = 28;
/** Una reunión sigue siendo «la próxima» durante sus primeros 5 minutos. */
export const JOIN_WINDOW_MIN = 5;

const LINK_HOSTS = [
    'zoom.us/',
    'meet.google.com/',
    'teams.microsoft.com/',
    'teams.live.com/',
    'webex.com/',
    'whereby.com/',
];

// Lo que corta una URL dentro de un texto: espacios y `"'<>)`.
const URL_END = /[\s"'<>)]/u;

/**
 * Primer enlace de videollamada que aparezca en los textos del evento, en orden.
 *
 * @param {Array<string|null|undefined>} texts URL, ubicación, descripción…
 * @returns {string|null}
 */
export function meetingLink(texts) {
    for (const text of texts) {
        if (!text)
            continue;
        let from = 0;
        for (;;) {
            const i = text.indexOf('https://', from);
            if (i < 0)
                break;
            from = i + 1;
            const rest = text.slice(i);
            const end = rest.search(URL_END);
            const url = end < 0 ? rest : rest.slice(0, end);
            if (LINK_HOSTS.some(h => url.includes(h)))
                return url.replaceAll('&amp;', '&');
        }
    }
    return null;
}

/**
 * Minutos que faltan según el reloj de la barra: minuto de inicio menos el minuto que marca
 * el reloj ahora, sin mirar los segundos. Así a las 16:00:59 una reunión de las 16:30 está
 * «en 30 min», igual que a las 16:00:00, y a las 15:59:59 «en 31 min».
 *
 * Se cuenta en minutos Unix: todos los husos horarios actuales van en minutos enteros, así
 * que el cambio de minuto Unix es el mismo que el del reloj local.
 *
 * @param {number} start segundos Unix
 * @param {number} now segundos Unix
 * @returns {number} negativo si la reunión empezó en un minuto anterior
 */
export function minutesUntil(start, now) {
    return Math.floor(start / 60) - Math.floor(now / 60);
}

/**
 * Cuenta atrás como en el original: «en 52 min», «en 1 h 8 min», «en 2 d 1 h», «ahora».
 * Desde el minuto de inicio en adelante es «ahora».
 *
 * @param {number} start segundos Unix
 * @param {number} now segundos Unix
 * @returns {string}
 */
export function countdown(start, now) {
    const m = minutesUntil(start, now);
    if (m <= 0)
        return 'ahora';
    const d = Math.floor(m / 1440);
    if (d >= 1) {
        const h = Math.floor((m % 1440) / 60);
        return h === 0 ? `en ${d} d` : `en ${d} d ${h} h`;
    }
    const h = Math.floor(m / 60);
    const min = m % 60;
    if (h === 0)
        return `en ${min} min`;
    return min === 0 ? `en ${h} h` : `en ${h} h ${min} min`;
}

/**
 * Corta a `max` caracteres (no bytes ni unidades UTF-16) y añade «…».
 *
 * @param {string} s
 * @param {number} max
 * @returns {string}
 */
export function truncate(s, max) {
    const chars = Array.from(s);
    if (chars.length <= max)
        return s;
    return `${chars.slice(0, max).join('').trimEnd()}…`;
}

function normalizeEmail(email) {
    return (email ?? '').trim().replace(/^mailto:/i, '').toLowerCase();
}

/**
 * ¿El usuario ha rechazado este evento? Se mira el asistente cuyo correo es el de la
 * cuenta del calendario (el equivalente a `isCurrentUser` de EventKit).
 *
 * @param {{attendees?: Array<{email: string, partstat?: string}>, selfEmails?: string[]}} ev
 * @returns {boolean}
 */
export function isDeclined(ev) {
    const self = new Set((ev.selfEmails ?? []).map(normalizeEmail).filter(Boolean));
    if (self.size === 0)
        return false;
    return (ev.attendees ?? []).some(a =>
        self.has(normalizeEmail(a.email)) && (a.partstat ?? '').toUpperCase() === 'DECLINED');
}

/**
 * De los eventos crudos del helper a la lista que se muestra: fuera los de todo el día,
 * los cancelados y los rechazados; una sola copia de cada invitación repetida entre
 * cuentas; ordenados por inicio y como mucho `MAX_EVENTS`.
 *
 * Evento crudo: {uid, title, start, end, allDay, cancelled, attendees, selfEmails, texts, color}
 * (`start` y `end` en segundos Unix).
 *
 * @param {object[]} raw
 * @param {number} now segundos Unix
 * @returns {Array<{uid: string, title: string, start: number, end: number, link: string|null, color: string|null}>}
 */
export function selectEvents(raw, now) {
    // Una misma invitación en dos cuentas llega con el mismo UID de iCalendar. El UID se
    // repite en cada ocurrencia de un evento periódico, así que va con la hora de inicio.
    // Si alguna copia está rechazada se ocultan todas: es la misma persona en dos cuentas.
    const groups = new Map();
    const order = [];
    for (const ev of raw) {
        if (ev.allDay || ev.cancelled)
            continue;
        if (!(ev.end > now) || !(ev.start < now + DAYS_AHEAD * 86400))
            continue;
        const key = ev.uid ? `${ev.uid}\n${Math.trunc(ev.start)}` : Symbol('sin-uid');
        let g = groups.get(key);
        if (!g) {
            g = {first: ev, declined: false};
            groups.set(key, g);
            order.push(g);
        }
        g.declined ||= isDeclined(ev);
    }

    return order
        .filter(g => !g.declined)
        .map(({first: ev}) => ({
            uid: ev.uid ?? '',
            title: ev.title?.trim() || 'Sin título',
            start: ev.start,
            end: ev.end,
            link: meetingLink(ev.texts ?? []),
            color: validColor(ev.color),
        }))
        .sort((a, b) => a.start - b.start)
        .slice(0, MAX_EVENTS);
}

/**
 * Solo colores `#rgb`/`#rrggbb`: van a parar a CSS de St.
 *
 * @param {string|null|undefined} c
 * @returns {string|null}
 */
export function validColor(c) {
    return typeof c === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(c) ? c : null;
}

/**
 * Índice de la próxima reunión: la primera que no lleva más de 5 minutos empezada, contados
 * en minutos del reloj (de las 16:30:00 a las 16:34:59 para una reunión de las 16:30).
 *
 * @param {Array<{start: number}>} events ordenados por inicio
 * @param {number} now
 * @returns {number} -1 si no hay
 */
export function nextIndex(events, now) {
    return events.findIndex(e => minutesUntil(e.start, now) > -JOIN_WINDOW_MIN);
}

/**
 * Texto de la barra superior y enlace al que lleva el clic directo, si lo hay.
 *
 * @param {Array<{title: string, start: number, link: string|null}>} events
 * @param {number} now
 * @param {string|null} joined enlace al que ya se ha unido (el clic vuelve a abrir el menú)
 * @returns {{text: string, join: string|null, next: number}}
 */
export function panelState(events, now, joined = null) {
    const next = nextIndex(events, now);
    if (next < 0)
        return {text: 'Sin reuniones', join: null, next};
    const e = events[next];
    const title = truncate(e.title, TITLE_MAX);
    if (minutesUntil(e.start, now) > 0)
        return {text: `${title} ${countdown(e.start, now)}`, join: null, next};
    const join = e.link && e.link !== joined ? e.link : null;
    return {text: `${join ? 'Unirse' : 'Ahora'} - ${title}`, join, next};
}

/**
 * Días naturales (hora local) entre `now` y `t`: 0 hoy, 1 mañana…
 *
 * @param {number} t segundos Unix
 * @param {number} now segundos Unix
 * @returns {number}
 */
export function dayOffset(t, now) {
    const a = new Date(now * 1000);
    const b = new Date(t * 1000);
    const da = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const db = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((db - da) / 86400000);
}

/**
 * Agrupa por día los eventos del menú, sin la próxima reunión (que va arriba).
 *
 * @param {Array<{start: number}>} events
 * @param {number} now
 * @param {number} skip índice que no se repite
 * @returns {Array<{offset: number, events: object[]}>}
 */
export function groupByDay(events, now, skip = -1) {
    const groups = [];
    events.forEach((e, i) => {
        if (i === skip)
            return;
        const offset = dayOffset(e.start, now);
        const last = groups.at(-1);
        if (last && last.offset === offset)
            last.events.push(e);
        else
            groups.push({offset, events: [e]});
    });
    return groups;
}
