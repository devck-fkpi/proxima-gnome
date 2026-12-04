// Tests de la lógica pura. Se ejecutan sin GNOME Shell:
//   gjs -m tests/logic.test.js
import System from 'system';

import {
    countdown, dayOffset, groupByDay, isDeclined, meetingLink, minutesUntil, nextIndex, panelState,
    selectEvents, truncate, validColor, MAX_EVENTS,
} from '../extension/lib/logic.js';

let failed = 0;
let passed = 0;

function eq(actual, expected, what) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a === e) {
        passed++;
    } else {
        failed++;
        printerr(`FALLO ${what}\n  esperado: ${e}\n  obtenido: ${a}`);
    }
}

// --- Enlaces (mismos casos que el original y alguno más) ---
eq(meetingLink(['Join: https://meet.google.com/abc-defg-hij\nmore']),
    'https://meet.google.com/abc-defg-hij', 'Meet en descripción');
eq(meetingLink(['<a href="https://acme.zoom.us/j/123?pwd=x&amp;y=1">']),
    'https://acme.zoom.us/j/123?pwd=x&y=1', 'Zoom en HTML con &amp;');
eq(meetingLink(['docs https://example.com/x y https://zoom.us/j/9']),
    'https://zoom.us/j/9', 'salta URLs que no son de reunión');
eq(meetingLink(['Sala 3, https://example.com']), null, 'sin enlace de reunión');
eq(meetingLink([null, '', undefined]), null, 'textos vacíos');
eq(meetingLink(['https://teams.microsoft.com/l/meetup-join/19%3a(x)']),
    'https://teams.microsoft.com/l/meetup-join/19%3a(x', 'corta en «)» como el original');
eq(meetingLink(['(https://teams.live.com/meet/123)']),
    'https://teams.live.com/meet/123', 'Teams personal entre paréntesis');
eq(meetingLink(["'https://acme.webex.com/meet/pepe'"]),
    'https://acme.webex.com/meet/pepe', 'Webex entre comillas simples');
eq(meetingLink(['https://whereby.com/sala\thttps://zoom.us/j/1']),
    'https://whereby.com/sala', 'Whereby, corta en tabulador');
eq(meetingLink(['http://zoom.us/j/1']), null, 'solo https, como el original');
eq(meetingLink(['https://example.com', 'Ubicación https://meet.google.com/x', 'https://zoom.us/j/2']),
    'https://meet.google.com/x', 'el orden de los textos manda (URL, ubicación, descripción)');

// --- Cuenta atrás (casos del original) ---
// T0 cae en minuto exacto (1_800_000_000 / 60 = 30_000_000).
const T0 = 1_800_000_000;
eq(countdown(T0 - 10, T0), 'ahora', 'pasada');
eq(countdown(T0, T0), 'ahora', 'justo ahora');
eq(countdown(T0 + 60, T0 + 59), 'en 1 min', 'último segundo del minuto anterior');
eq(countdown(T0 + 120, T0 + 59), 'en 2 min', 'a 61 s, el reloj aún marca dos minutos antes');
eq(countdown(T0 + 3600, T0), 'en 1 h', 'una hora');
eq(countdown(T0 + 68 * 60, T0), 'en 1 h 8 min', 'h y min');
eq(countdown(T0 + 48 * 3600, T0), 'en 2 d', 'días exactos');
eq(countdown(T0 + 49 * 3600, T0), 'en 2 d 1 h', 'días y horas');
eq(countdown(T0 + 43 * 3600 + 30 * 60, T0), 'en 1 d 19 h', 'días y horas sin minutos');
eq(countdown(T0 + 86400, T0 + 59), 'en 1 d', 'a las 23:59:59 del día anterior ya es 1 d');
eq(countdown(T0 + 86400, T0 + 60), 'en 23 h 59 min', 'un minuto después ya no');

// --- Cuenta atrás con el reloj de la barra (bug: iba 1-2 minutos por delante) ---
// Reunión a las 16:30 en punto, hora local: los minutos que faltan son los que marca el reloj.
const r1630 = new Date(2026, 11, 3, 16, 30, 0).getTime() / 1000;
const at = (h, m, s) => new Date(2026, 11, 3, h, m, s).getTime() / 1000;
const reunion = [{title: 'Revisión', start: r1630, link: 'https://meet.google.com/abc'}];
eq(panelState(reunion, at(16, 0, 0)).text, 'Revisión en 30 min', 'reloj 16:00, a las 16:00:00');
eq(panelState(reunion, at(16, 0, 59)).text, 'Revisión en 30 min', 'reloj 16:00, a las 16:00:59');
eq(panelState(reunion, at(15, 59, 59)).text, 'Revisión en 31 min', 'reloj 15:59, a las 15:59:59');
eq(panelState(reunion, at(16, 29, 59)).text, 'Revisión en 1 min', 'último segundo antes de empezar');
eq(panelState(reunion, at(16, 30, 0)).text, 'Unirse - Revisión', 'a las 16:30:00 en punto, Unirse');
eq(panelState(reunion, at(16, 34, 59)).text, 'Unirse - Revisión', 'Unirse hasta el final del minuto 16:34');
eq(panelState(reunion, at(16, 35, 0)).text, 'Sin reuniones', 'a las 16:35:00 deja de ser la próxima');
eq(panelState([{...reunion[0], start: r1630 + 86400 + 3600}], at(16, 0, 59)).text,
    'Revisión en 1 d 1 h', 'días y horas con la misma cuenta por minutos');
eq(panelState([{...reunion[0], start: r1630 + 3600}], at(16, 0, 59)).text,
    'Revisión en 1 h 30 min', 'horas y minutos con la misma cuenta por minutos');
// Un inicio con segundos (los eventos ficticios de tests/fixtures lo tienen) también va por
// minuto del reloj: antes daba 31 por redondear hacia arriba los segundos sobrantes.
eq(panelState([{...reunion[0], start: r1630 + 17}], at(16, 0, 0)).text, 'Revisión en 30 min',
    'inicio a las 16:30:17: cuenta el minuto 16:30');
eq(panelState([{...reunion[0], start: r1630 + 17}], at(16, 30, 0)).text, 'Unirse - Revisión',
    'inicio a las 16:30:17: Unirse desde las 16:30:00, como marca el reloj');
eq(minutesUntil(r1630, at(16, 0, 30)), 30, 'minutesUntil');
eq(minutesUntil(r1630, at(16, 31, 0)), -1, 'minutesUntil negativo si ya empezó');

// --- Truncado ---
eq(truncate('Reunión semanal de equipo muy larga', 10), 'Reunión se…', 'original');
eq(truncate('Corto', 10), 'Corto', 'no corta si cabe');
eq(truncate('1234567890', 10), '1234567890', 'justo en el límite');
eq(truncate('Daily del equipo', 6), 'Daily…', 'quita el espacio final antes de «…»');
eq(truncate('😀😀😀😀', 2), '😀😀…', 'cuenta caracteres, no unidades UTF-16');

// --- Rechazos ---
eq(isDeclined({selfEmails: ['Yo@Empresa.com'], attendees: [{email: 'mailto:yo@empresa.com', partstat: 'DECLINED'}]}),
    true, 'rechazado (mayúsculas y mailto:)');
eq(isDeclined({selfEmails: ['yo@empresa.com'], attendees: [{email: 'mailto:otro@empresa.com', partstat: 'DECLINED'}]}),
    false, 'rechazado por otro');
eq(isDeclined({selfEmails: ['yo@empresa.com'], attendees: [{email: 'mailto:yo@empresa.com', partstat: 'ACCEPTED'}]}),
    false, 'aceptado');
eq(isDeclined({selfEmails: [], attendees: [{email: 'mailto:yo@empresa.com', partstat: 'DECLINED'}]}),
    false, 'sin correo de cuenta no se puede saber');

// --- Filtros y deduplicado ---
const NOW = 1_800_000_000;
const base = {
    uid: 'u1', title: 'Equipo', start: NOW + 600, end: NOW + 2400, allDay: false, cancelled: false,
    attendees: [], selfEmails: ['yo@empresa.com'], texts: [], color: '#62a0ea',
};
const ev = over => ({...base, ...over});

eq(selectEvents([ev({allDay: true})], NOW), [], 'fuera todo el día');
eq(selectEvents([ev({cancelled: true})], NOW), [], 'fuera cancelados');
eq(selectEvents([ev({attendees: [{email: 'mailto:yo@empresa.com', partstat: 'DECLINED'}]})], NOW), [],
    'fuera rechazados');
eq(selectEvents([ev({start: NOW - 7200, end: NOW - 60})], NOW), [], 'fuera los ya terminados');
eq(selectEvents([ev({start: NOW + 8 * 86400, end: NOW + 8 * 86400 + 60})], NOW), [], 'fuera más allá de 7 días');
eq(selectEvents([ev({start: NOW - 600, end: NOW + 600})], NOW).length, 1, 'se queda la que está en curso');

eq(selectEvents([ev({color: '#111111'}), ev({color: '#222222', selfEmails: ['yo@personal.com']})], NOW)
    .map(e => e.color), ['#111111'], 'misma invitación en dos cuentas: una sola');
eq(selectEvents([ev({}), ev({start: NOW + 86400, end: NOW + 86400 + 1800})], NOW).length, 2,
    'mismo UID en otra fecha (periódico): no es duplicado');
eq(selectEvents([
    ev({}),
    ev({selfEmails: ['yo@personal.com'], attendees: [{email: 'yo@personal.com', partstat: 'DECLINED'}]}),
], NOW), [], 'si alguna copia está rechazada se ocultan todas');
eq(selectEvents([ev({uid: ''}), ev({uid: ''})], NOW).length, 2, 'sin UID no se deduplica');

eq(selectEvents([ev({uid: 'b', start: NOW + 900}), ev({uid: 'a', start: NOW + 300})], NOW).map(e => e.uid),
    ['a', 'b'], 'ordena por inicio');
eq(selectEvents(Array.from({length: 20}, (_, i) => ev({uid: `u${i}`, start: NOW + 60 * (i + 1)})), NOW).length,
    MAX_EVENTS, 'máximo 12 eventos');
eq(selectEvents([ev({title: '  '})], NOW)[0].title, 'Sin título', 'título vacío');
eq(selectEvents([ev({texts: [null, 'Sala 2', 'Únete: https://meet.google.com/abc']})], NOW)[0].link,
    'https://meet.google.com/abc', 'enlace desde la descripción');
eq(selectEvents([ev({color: 'red; background-image: url(x)'})], NOW)[0].color, null, 'color no válido fuera');

eq(validColor('#abc'), '#abc', 'color corto');
eq(validColor('#62A0EA'), '#62A0EA', 'color largo');
eq(validColor(null), null, 'sin color');

// --- Barra superior ---
const events = [
    {title: 'Pasada hace rato', start: NOW - 900, link: 'https://zoom.us/j/0'},
    {title: 'Daily', start: NOW - 120, link: 'https://meet.google.com/abc'},
    {title: 'Planificación', start: NOW + 3600, link: null},
];
eq(nextIndex(events, NOW), 1, 'la próxima ignora las empezadas hace más de 5 min');
eq(panelState(events, NOW), {text: 'Unirse - Daily', join: 'https://meet.google.com/abc', next: 1},
    'primeros 5 min con enlace: Unirse');
eq(panelState(events, NOW, 'https://meet.google.com/abc'), {text: 'Ahora - Daily', join: null, next: 1},
    'tras unirse el clic vuelve al menú');
eq(panelState([{...events[1], link: null}], NOW), {text: 'Ahora - Daily', join: null, next: 0},
    'empezada sin enlace: Ahora');
eq(panelState(events, NOW + 181), {text: 'Planificación en 57 min', join: null, next: 2},
    'pasados 5 min salta a la siguiente');
eq(panelState([{title: 'Revisión trimestral de objetivos con dirección', start: NOW + 52 * 60, link: null}], NOW).text,
    'Revisión trimestral de objet… en 52 min', 'título truncado a 28');
eq(panelState([], NOW), {text: 'Sin reuniones', join: null, next: -1}, 'sin reuniones');
eq(panelState([events[0]], NOW).text, 'Sin reuniones', 'solo una ya empezada hace rato');

// --- Días ---
const mid = new Date(2026, 11, 3, 23, 30).getTime() / 1000; // 3 dic 23:30 hora local
eq(dayOffset(mid + 15 * 60, mid), 0, 'mismo día');
eq(dayOffset(mid + 45 * 60, mid), 1, 'pasada la medianoche es mañana');
eq(dayOffset(mid + 3 * 86400, mid), 3, 'dentro de 3 días');
const marzo = new Date(2026, 2, 28, 12, 0).getTime() / 1000; // cambio de hora el 29 de marzo
eq(dayOffset(marzo + 2 * 86400, marzo), 2, 'cruza el cambio de hora');

eq(groupByDay([
    {start: mid + 60}, {start: mid + 120}, {start: mid + 3600}, {start: mid + 2 * 86400},
], mid, 0).map(g => [g.offset, g.events.length]), [[0, 1], [1, 1], [2, 1]], 'agrupa por día sin la próxima');

print(`${passed} correctos, ${failed} fallidos`);
System.exit(failed ? 1 : 0);
