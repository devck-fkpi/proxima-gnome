// Lógica pura de Proxima: sin GNOME Shell ni GObject, para poder probarla con `gjs -m`.
// Porta el comportamiento de fitnesskpi/proxima (src/main.rs) y añade los estados de la barra,
// las reuniones seguidas, la línea del día y los asistentes del menú.

export const DAYS_AHEAD = 7;
export const MAX_EVENTS = 12;
export const TITLE_MAX = 28;
/** Durante sus primeros 5 minutos, una reunión con enlace se ofrece para unirse. */
export const JOIN_WINDOW_MIN = 5;
/** Hasta aquí la barra cuenta atrás; más lejos enseña la hora. */
export const SOON_MIN = 60;
/** Desde aquí la cuenta atrás va en ámbar. */
export const IMMINENT_MIN = 10;
/** En los últimos minutos de una reunión con otra justo detrás, la barra avisa. */
export const FOLLOW_WARN_MIN = 10;
/** Si un evento llega sin hora de fin, dura esto. */
export const DEFAULT_DURATION_MIN = 30;
/** El aviso de reunión seguida salta a estos minutos del final. */
export const FOLLOW_NOTIFY_MIN = 5;
/** «Recordar en 2 min». */
export const SNOOZE_MIN = 2;
/** Asistentes que se ven con sus iniciales; el resto va en «+N». */
export const MAX_AVATARS = 3;
/** La línea del día cubre al menos de 9:00 a 19:00. */
export const DAY_FROM_HOUR = 9;
export const DAY_TO_HOUR = 19;
/** Al abrir el menú se pide a Evolution Data Server que sincronice, como mucho una vez por esto. */
export const REFRESH_MIN_SECS = 60;
/** Interfaz D-Bus de cada calendario abierto en Evolution Data Server. */
export const EDS_CALENDAR_IFACE = 'org.gnome.evolution.dataserver.Calendar';

const SERVICES = [
    ['meet.google.com/', 'Google Meet'],
    ['zoom.us/', 'Zoom'],
    ['teams.microsoft.com/', 'Microsoft Teams'],
    ['teams.live.com/', 'Microsoft Teams'],
    ['webex.com/', 'Webex'],
    ['whereby.com/', 'Whereby'],
];
const LINK_HOSTS = SERVICES.map(([host]) => host);

// Colores de Adwaita oscuros para que las iniciales en blanco se lean bien.
const AVATAR_COLORS = ['#1c71d8', '#c64600', '#26a269', '#813d9c', '#a51d2d', '#865e3c', '#0b7a83', '#9c6e03'];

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
 * Nombre del servicio de la videollamada, sacado del enlace. Solo texto: nada de logos.
 *
 * @param {string|null} link
 * @returns {string|null}
 */
export function serviceName(link) {
    if (!link)
        return null;
    return SERVICES.find(([host]) => link.includes(host))?.[1] ?? null;
}

/**
 * Ubicación física del evento: la ubicación sin URLs. Null si no queda nada.
 *
 * @param {string|null|undefined} location
 * @returns {string|null}
 */
export function placeName(location) {
    const s = (location ?? '').replace(/https?:\/\/\S+/gu, '').replace(/\s+/gu, ' ')
        .replace(/^[\s,;·-]+|[\s,;·-]+$/gu, '');
    return s || null;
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
 * Duración en texto: «25 min», «1 h», «1 h 5 min».
 *
 * @param {number} min minutos
 * @returns {string}
 */
export function durationText(min) {
    const m = Math.max(0, Math.round(min));
    const h = Math.floor(m / 60);
    const rest = m % 60;
    if (h === 0)
        return `${rest} min`;
    return rest === 0 ? `${h} h` : `${h} h ${rest} min`;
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
    return `en ${durationText(m)}`;
}

/**
 * Hora local «HH:MM», como el reloj de la barra.
 *
 * @param {number} t segundos Unix
 * @returns {string}
 */
export function hhmm(t) {
    const d = new Date(t * 1000);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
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

const firstLetter = word => Array.from(word).find(c => /[\p{L}\p{N}]/u.test(c))?.toLocaleUpperCase() ?? '';

/**
 * Iniciales como las de Adw.Avatar: primera letra de la primera y de la última palabra del
 * nombre. Sin nombre, del correo («ana.ruiz@…» → «AR»). Lo que va entre paréntesis no cuenta y
 * «Ruiz, Ana» se lee como «Ana Ruiz».
 *
 * @param {string|null|undefined} name
 * @param {string|null|undefined} email
 * @returns {string}
 */
export function initials(name, email) {
    let src = (name ?? '').replace(/\([^)]*\)|\[[^\]]*\]/gu, ' ').trim();
    // «Ruiz, Ana» (como lo escribe Outlook) → «Ana Ruiz».
    const parts = src.split(',');
    if (parts.length === 2 && parts[0].trim() && parts[1].trim())
        src = `${parts[1].trim()} ${parts[0].trim()}`;
    if (!src || src.includes('@'))
        src = normalizeEmail(src.includes('@') ? src : email).split('@')[0].replace(/[._+-]+/gu, ' ');
    const words = src.split(/\s+/u).filter(w => firstLetter(w));
    if (words.length === 0)
        return '?';
    const first = firstLetter(words[0]);
    return words.length > 1 ? first + firstLetter(words.at(-1)) : first;
}

/**
 * Color fijo para cada persona, sacado de su nombre o correo.
 *
 * @param {string} key
 * @returns {string}
 */
export function avatarColor(key) {
    let h = 0;
    for (const c of key ?? '')
        h = (h * 31 + c.codePointAt(0)) >>> 0;
    return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

/**
 * Asistentes que se enseñan: fuera las salas y recursos, los que han rechazado y los
 * repetidos. Cada uno con nombre, iniciales y color.
 *
 * @param {Array<{email?: string, name?: string, partstat?: string, cutype?: string}>} raw
 * @returns {Array<{name: string, initials: string, color: string}>}
 */
export function attendeeList(raw) {
    const seen = new Set();
    const list = [];
    for (const a of raw ?? []) {
        const cutype = (a.cutype ?? '').toUpperCase();
        if (cutype === 'ROOM' || cutype === 'RESOURCE')
            continue;
        if ((a.partstat ?? '').toUpperCase() === 'DECLINED')
            continue;
        const email = normalizeEmail(a.email);
        const key = email || (a.name ?? '').trim().toLowerCase();
        if (!key || seen.has(key))
            continue;
        seen.add(key);
        const name = (a.name ?? '').trim() || email;
        list.push({name, initials: initials(a.name, email), color: avatarColor(key)});
    }
    return list;
}

/**
 * Los primeros `max` asistentes y cuántos quedan para el «+N».
 *
 * @param {object[]} attendees
 * @param {number} max
 * @returns {{shown: object[], more: number}}
 */
export function avatarRow(attendees, max = MAX_AVATARS) {
    const list = attendees ?? [];
    return {shown: list.slice(0, max), more: Math.max(0, list.length - max)};
}

/**
 * De los eventos crudos del helper a la lista que se muestra: fuera los de todo el día,
 * los cancelados y los rechazados; una sola copia de cada invitación repetida entre
 * cuentas; ordenados por inicio. De los que no han terminado, como mucho `MAX_EVENTS`.
 * Los que ya terminaron hoy (desde `dayStart`) se quedan para la línea del día.
 *
 * Evento crudo: {uid, title, start, end, allDay, cancelled, attendees, selfEmails, texts,
 * location, color, calendar, calendarId, rid} (`start` y `end` en segundos Unix).
 *
 * @param {object[]} raw
 * @param {number} now segundos Unix
 * @param {number} [dayStart] desde cuándo se guardan los ya terminados (por defecto, nada)
 * @returns {object[]}
 */
export function selectEvents(raw, now, dayStart = now) {
    // Una misma invitación en dos cuentas llega con el mismo UID de iCalendar. El UID se
    // repite en cada ocurrencia de un evento periódico, así que va con la hora de inicio.
    // Si alguna copia está rechazada se ocultan todas: es la misma persona en dos cuentas.
    const groups = new Map();
    const order = [];
    const since = Math.min(dayStart, now);
    for (const ev of raw) {
        if (ev.allDay || ev.cancelled)
            continue;
        const end = ev.end > ev.start ? ev.end : ev.start + DEFAULT_DURATION_MIN * 60;
        if (!(end > since) || !(ev.start < now + DAYS_AHEAD * 86400))
            continue;
        const key = ev.uid ? `${ev.uid}\n${Math.trunc(ev.start)}` : Symbol('sin-uid');
        let g = groups.get(key);
        if (!g) {
            g = {first: ev, end, declined: false};
            groups.set(key, g);
            order.push(g);
        }
        g.declined ||= isDeclined(ev);
    }

    const all = order
        .filter(g => !g.declined)
        .map(({first: ev, end}) => {
            const link = meetingLink(ev.texts ?? []);
            return {
                uid: ev.uid ?? '',
                title: ev.title?.trim() || 'Sin título',
                start: ev.start,
                end,
                link,
                service: serviceName(link),
                place: placeName(ev.location ?? ev.texts?.[1]),
                color: validColor(ev.color),
                calendar: ev.calendar?.trim() || null,
                calendarId: ev.calendarId ?? null,
                rid: ev.rid ?? null,
                attendees: attendeeList(ev.attendees),
            };
        })
        .sort((a, b) => a.start - b.start);
    const past = all.filter(e => e.end <= now);
    const upcoming = all.filter(e => e.end > now).slice(0, MAX_EVENTS);
    return [...past, ...upcoming];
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
 * ¿`b` empieza justo cuando acaba `a`, sin hueco? Se cuenta en minutos del reloj.
 *
 * @param {{start: number, end: number}} a
 * @param {{start: number}} b
 * @returns {boolean}
 */
export function isFollowUp(a, b) {
    return a !== b && b.start > a.start && minutesUntil(b.start, a.end) === 0;
}

/**
 * Índice de la reunión que empieza justo al acabar `events[i]`, o -1.
 *
 * @param {object[]} events
 * @param {number} i
 * @returns {number}
 */
export function followOf(events, i) {
    return i < 0 ? -1 : events.findIndex(e => isFollowUp(events[i], e));
}

/**
 * ¿Alguna reunión acaba justo cuando empieza `events[i]`? Es la etiqueta «Seguida».
 *
 * @param {object[]} events
 * @param {number} i
 * @returns {boolean}
 */
export function isFollowing(events, i) {
    return events.some(e => isFollowUp(e, events[i]));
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
 * Inicio del día local de `now`, en segundos Unix.
 *
 * @param {number} now
 * @returns {number}
 */
export function startOfDay(now) {
    const d = new Date(now * 1000);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000;
}

const ICONS = {
    later: 'x-office-calendar-symbolic',
    soon: 'alarm-symbolic',
    imminent: null,
    join: 'camera-video-symbolic',
    ongoing: 'camera-video-symbolic',
    followup: 'go-next-symbolic',
    free: 'object-select-symbolic',
};
const STYLES = {
    later: 'quiet', soon: 'quiet', imminent: 'amber', join: 'join', ongoing: 'quiet',
    followup: 'amber', free: 'muted',
};

/**
 * Estado de la barra superior. Ocho caras según lo cerca que esté la reunión:
 *
 * - `later`     más de 1 h, hoy: «Título · 16:30», icono de calendario.
 * - `soon`      de 60 a 11 min: «Título en 25 min», icono de alarma.
 * - `imminent`  de 10 a 1 min: lo mismo en ámbar, con un punto.
 * - `join`      primeros 5 min con enlace: pastilla azul «Unirse · Título»; el clic une.
 * - `ongoing`   en curso: «Título · quedan 18 min» y una línea de progreso.
 * - `followup`  últimos 10 min con otra justo detrás: «Termina 17:30 → Título», en ámbar.
 * - `free`      nada más hoy: «Sin reuniones hoy», apagado.
 * - compacto    (formato `compact`) solo icono y tiempo.
 *
 * Con formato `full` lo que está a más de 1 h también va con cuenta atrás.
 *
 * @param {object[]} events los que no han terminado, ordenados por inicio
 * @param {number} now segundos Unix
 * @param {{joined?: string|null, format?: 'auto'|'compact'|'full'}} [opts]
 * @returns {{kind: string, text: string, label: string, icon: string|null, style: string,
 *   dot: boolean, progress: number|null, join: string|null, event: number, follow: number,
 *   card: number, joinTarget: number}}
 */
export function barState(events, now, {joined = null, format = 'auto'} = {}) {
    const started = [];
    let upcoming = -1;
    events.forEach((e, i) => {
        if (!(e.end > now))
            return;
        if (minutesUntil(e.start, now) <= 0)
            started.push(i);
        else if (upcoming < 0)
            upcoming = i;
    });
    // De las que están en curso, la última en empezar: es en la que se está.
    const current = started.length ? started.at(-1) : -1;
    const joinable = started.filter(i => {
        const e = events[i];
        return e.link && e.link !== joined && minutesUntil(e.start, now) > -JOIN_WINDOW_MIN;
    });
    const follow = followOf(events, current);
    const m = upcoming >= 0 ? minutesUntil(events[upcoming].start, now) : Infinity;

    let kind;
    let event;
    if (joinable.length) {
        kind = 'join';
        event = joinable.at(-1);
    } else if (follow >= 0 && minutesUntil(events[current].end, now) <= FOLLOW_WARN_MIN) {
        kind = 'followup';
        event = current;
    } else if (m <= IMMINENT_MIN) {
        kind = 'imminent';
        event = upcoming;
    } else if (current >= 0) {
        kind = 'ongoing';
        event = current;
    } else if (m <= SOON_MIN) {
        kind = 'soon';
        event = upcoming;
    } else if (upcoming >= 0 && dayOffset(events[upcoming].start, now) === 0) {
        kind = 'later';
        event = upcoming;
    } else {
        kind = 'free';
        event = upcoming;
    }

    const e = events[event];
    const title = e ? truncate(e.title, TITLE_MAX) : '';
    const left = e ? Math.max(1, minutesUntil(e.end, now)) : 0;
    let text, short;
    switch (kind) {
    case 'join':
        text = `Unirse · ${title}`;
        short = 'Unirse';
        break;
    case 'followup':
        text = `Termina ${hhmm(e.end)} → ${truncate(events[follow].title, TITLE_MAX)}`;
        short = hhmm(e.end);
        break;
    case 'ongoing':
        text = `${title} · quedan ${durationText(left)}`;
        short = durationText(left);
        break;
    case 'imminent':
    case 'soon':
        text = `${title} ${countdown(e.start, now)}`;
        short = durationText(m);
        break;
    case 'later':
        text = format === 'full' ? `${title} ${countdown(e.start, now)}` : `${title} · ${hhmm(e.start)}`;
        short = hhmm(e.start);
        break;
    default:
        text = 'Sin reuniones hoy';
        short = '';
    }

    let icon = ICONS[kind];
    if (kind === 'ongoing' && !e.link)
        icon = 'x-office-calendar-symbolic';
    const progress = kind === 'ongoing'
        ? Math.min(1, Math.max(0, (now - e.start) / Math.max(60, e.end - e.start)))
        : null;

    // La tarjeta del menú: en `followup`, la que viene; si no, aquella de la que habla la barra.
    const card = kind === 'followup' ? follow : event;
    // El atajo une a la reunión en curso o a la siguiente (o, a punto de acabar, a la de detrás).
    let joinTarget = started.filter(i => events[i].link).at(-1) ?? -1;
    if (kind === 'join')
        joinTarget = event;
    else if (kind === 'followup' && events[follow].link)
        joinTarget = follow;
    else if (joinTarget < 0)
        joinTarget = events.findIndex(x => x.link && x.end > now && minutesUntil(x.start, now) > 0);

    return {
        kind,
        text: format === 'compact' ? short : text,
        // Texto completo siempre, para el lector de pantalla y la descripción emergente.
        label: text,
        icon,
        style: STYLES[kind],
        dot: kind === 'imminent',
        progress,
        join: kind === 'join' ? e.link : null,
        event: event ?? -1,
        follow,
        card: card ?? -1,
        joinTarget,
    };
}

/**
 * Etiqueta de la tarjeta del menú: «Siguiente · en 25 min» o «Ahora · quedan 18 min».
 *
 * @param {{start: number, end: number}} e
 * @param {number} now
 * @returns {string}
 */
export function cardLabel(e, now) {
    if (minutesUntil(e.start, now) <= 0)
        return `Ahora · quedan ${durationText(Math.max(1, minutesUntil(e.end, now)))}`;
    return `Siguiente · ${countdown(e.start, now)}`;
}

/**
 * «16:30 – 17:15 · 45 min».
 *
 * @param {{start: number, end: number}} e
 * @returns {string}
 */
export function timeRange(e) {
    return `${hhmm(e.start)} – ${hhmm(e.end)} · ${durationText((e.end - e.start) / 60)}`;
}

/**
 * Tiempo libre desde ahora. Si hay una reunión en curso, hasta cuándo se está ocupado
 * (encadenando las que se solapan o van seguidas).
 *
 * @param {object[]} events ordenados por inicio
 * @param {number} now
 * @returns {{busy: boolean, text: string}}
 */
export function freeTime(events, now) {
    const live = events.filter(e => e.end > now);
    let until = now;
    for (const e of live) {
        if (e.start <= until && e.end > until)
            until = e.end;
    }
    if (until > now)
        return {busy: true, text: `Libre desde las ${hhmm(until)}`};
    const next = live.find(e => e.start > now && dayOffset(e.start, now) === 0);
    if (!next)
        return {busy: false, text: 'Libre el resto del día'};
    return {busy: false, text: `Libre ${durationText(minutesUntil(next.start, now))}`};
}

/**
 * La línea del día del menú: de 9:00 a 19:00 o lo que haga falta para que quepan las
 * reuniones de hoy y la hora actual. Posiciones de 0 a 1. Null si hoy no hay reuniones.
 *
 * @param {object[]} events todos los de hoy que hay (también los ya terminados)
 * @param {number} now
 * @returns {{from: number, to: number, label: string, blocks: Array<{left: number, width: number,
 *   color: string|null}>, now: number|null, free: {busy: boolean, text: string}}|null}
 */
export function dayTimeline(events, now) {
    const day = startOfDay(now);
    const d = new Date(day * 1000);
    const at = h => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h).getTime() / 1000;
    const next = at(24);
    const today = events.filter(e => e.end > day && e.start < next);
    if (today.length === 0)
        return null;

    const hourOf = t => (t <= day ? 0 : t >= next ? 24 : new Date(t * 1000).getHours());
    let fromH = Math.min(DAY_FROM_HOUR, hourOf(now), ...today.map(e => hourOf(e.start)));
    let toH = Math.max(DAY_TO_HOUR, hourOf(now) + 1, ...today.map(e => {
        const h = hourOf(e.end);
        return at(h) < Math.min(e.end, next) ? h + 1 : h;
    }));
    fromH = Math.max(0, fromH);
    toH = Math.min(24, toH);
    const from = at(fromH);
    const to = at(toH);
    const span = to - from;
    const frac = t => Math.min(1, Math.max(0, (t - from) / span));

    return {
        from,
        to,
        label: `Hoy, ${fromH}:00 a ${toH}:00`,
        blocks: today.map(e => ({
            left: frac(e.start),
            width: Math.max(0, frac(e.end) - frac(e.start)),
            color: e.color,
        })),
        now: now >= from && now <= to ? frac(now) : null,
        free: freeTime(events, now),
    };
}

/**
 * Agrupa por día los eventos del menú, sin el de la tarjeta (que va arriba).
 *
 * @param {Array<{start: number}>} events
 * @param {number} now
 * @param {number} skip índice que no se repite
 * @returns {Array<{offset: number, events: object[], indices: number[]}>}
 */
export function groupByDay(events, now, skip = -1) {
    const groups = [];
    events.forEach((e, i) => {
        if (i === skip)
            return;
        const offset = dayOffset(e.start, now);
        const last = groups.at(-1);
        if (last && last.offset === offset) {
            last.events.push(e);
            last.indices.push(i);
        } else {
            groups.push({offset, events: [e], indices: [i]});
        }
    });
    return groups;
}

/**
 * ¿Hay alguna reunión en curso?
 *
 * @param {object[]} events
 * @param {number} now
 * @returns {boolean}
 */
export function inMeeting(events, now) {
    return events.some(e => e.end > now && minutesUntil(e.start, now) <= 0);
}

/**
 * Clave de un aviso: tipo, UID e inicio (el UID se repite en las periódicas).
 *
 * @param {string} kind
 * @param {{uid: string, start: number}} e
 * @returns {string}
 */
export function reminderKey(kind, e) {
    return `${kind}:${e.uid}:${e.start}`;
}

/**
 * Avisos que tocan ahora y no se han dado ya:
 * - `start`: a `before` minutos o menos del inicio (si la sesión empieza tarde, también).
 * - `followup`: en los últimos 5 minutos de una reunión con otra justo detrás.
 *
 * @param {object[]} events ordenados por inicio
 * @param {number} now
 * @param {{before?: number, backToBack?: boolean}} opts `before` 0 desactiva el primero
 * @param {Set<string>} sent claves ya avisadas
 * @returns {Array<{kind: string, index: number, follow?: number, key: string}>}
 */
export function dueReminders(events, now, {before = 1, backToBack = true} = {}, sent = new Set()) {
    const due = [];
    events.forEach((e, i) => {
        if (!(e.end > now))
            return;
        const m = minutesUntil(e.start, now);
        if (before > 0 && m > 0 && m <= before && !sent.has(reminderKey('start', e)))
            due.push({kind: 'start', index: i, key: reminderKey('start', e)});
        if (!backToBack || m > 0)
            return;
        const left = minutesUntil(e.end, now);
        const follow = followOf(events, i);
        if (follow >= 0 && left > 0 && left <= FOLLOW_NOTIFY_MIN && !sent.has(reminderKey('followup', e)))
            due.push({kind: 'followup', index: i, follow, key: reminderKey('followup', e)});
    });
    return due;
}

/**
 * Texto del aviso antes de empezar: «Planificación en 1 min» y «16:30 · Google Meet · 6 asistentes».
 *
 * @param {object} e
 * @param {number} now
 * @returns {{title: string, body: string}}
 */
export function reminderText(e, now) {
    const name = truncate(e.title, 60);
    const title = minutesUntil(e.start, now) > 0 ? `${name} ${countdown(e.start, now)}` : `${name} ha empezado`;
    const parts = [hhmm(e.start)];
    if (e.service || e.place)
        parts.push(e.service ?? e.place);
    const n = e.attendees?.length ?? 0;
    if (n > 0)
        parts.push(n === 1 ? '1 asistente' : `${n} asistentes`);
    return {title, body: parts.join(' · ')};
}

/**
 * Texto del aviso de reunión seguida: «Quedan 5 min · después, Daily».
 *
 * @param {object} current
 * @param {object} next
 * @param {number} now
 * @returns {{title: string, body: string}}
 */
export function followUpText(current, next, now) {
    const name = truncate(next.title, 60);
    return {
        title: `Quedan ${durationText(Math.max(1, minutesUntil(current.end, now)))} · después, ${name}`,
        body: `${name} empieza a las ${hhmm(next.start)}, sin hueco entre medias`,
    };
}

/**
 * Qué hacer con No molestar: ponerlo al entrar en una reunión, restaurarlo al acabar o si se
 * desactiva la opción. Solo se restaura lo que Proxima puso (`active`).
 *
 * @param {{enabled: boolean, meeting: boolean, active: boolean}} s
 * @returns {'on'|'restore'|null}
 */
export function dndAction({enabled, meeting, active}) {
    if (enabled && meeting && !active)
        return 'on';
    if (active && !(enabled && meeting))
        return 'restore';
    return null;
}

/**
 * Si se puede pedir otra sincronización a Evolution Data Server: la primera siempre, y luego
 * una por intervalo para no machacar a Google cada vez que se abre el menú. Si el reloj ha ido
 * hacia atrás, no se bloquea hasta que vuelva a alcanzar la última.
 *
 * @param {number|null} last  cuándo se pidió la última (s), o null si nunca
 * @param {number} now
 * @param {number} [minSecs]
 * @returns {boolean}
 */
export function refreshAllowed(last, now, minSecs = REFRESH_MIN_SECS) {
    return last === null || now < last || now - last >= minSecs;
}

/**
 * Si un PropertiesChanged de D-Bus dice que un calendario de EDS ha cambiado: su propiedad
 * Revision cambia con cada evento creado, modificado o borrado, y solo entonces (una
 * sincronización que no trae nada nuevo no la toca).
 *
 * @param {string} iface  interfaz cuyas propiedades cambian
 * @param {object|null} changed  propiedades cambiadas (nombre → valor)
 * @param {string[]} [invalidated]
 * @returns {boolean}
 */
export function calendarChanged(iface, changed, invalidated = []) {
    if (iface !== EDS_CALENDAR_IFACE)
        return false;
    return Object.hasOwn(changed ?? {}, 'Revision') || invalidated.includes('Revision');
}

/**
 * Agrupa avisos seguidos en una sola llamada: `fn` corre `delay` ms después del último
 * `trigger()`, y como mucho `maxWait` ms después del primero de la ráfaga (para que una
 * sincronización larga no la retrase sin fin). Los temporizadores se inyectan para poder
 * probarlo sin bucle principal.
 */
export class Debouncer {
    /**
     * @param {Function} fn
     * @param {object} opts
     * @param {number} opts.delay
     * @param {number} opts.maxWait
     * @param {(ms: number, cb: Function) => any} opts.schedule  programa `cb`; devuelve su id
     * @param {(id: any) => void} opts.cancel
     * @param {() => number} opts.now  reloj en ms
     */
    constructor(fn, {delay, maxWait, schedule, cancel, now}) {
        this._fn = fn;
        this._delay = delay;
        this._maxWait = maxWait;
        this._schedule = schedule;
        this._cancelTimer = cancel;
        this._now = now;
        this._timer = null;
        this._first = 0;
    }

    get pending() {
        return this._timer !== null;
    }

    trigger() {
        const now = this._now();
        if (this._timer === null)
            this._first = now;
        else
            this._cancelTimer(this._timer);
        const wait = Math.max(0, Math.min(this._delay, this._first + this._maxWait - now));
        this._timer = this._schedule(wait, () => {
            this._timer = null;
            this._fn();
        });
    }

    cancel() {
        if (this._timer !== null)
            this._cancelTimer(this._timer);
        this._timer = null;
    }
}
