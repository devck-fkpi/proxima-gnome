// Tests de la lógica pura. Se ejecutan sin GNOME Shell:
//   gjs -m tests/logic.test.js
import System from 'system';

import {
    countdown, dayOffset, groupByDay, isDeclined, meetingLink, nextIndex, panelState,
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
eq(countdown(-10), 'ahora', 'pasada');
eq(countdown(0), 'ahora', 'justo ahora');
eq(countdown(1), 'en 1 min', 'redondea hacia arriba');
eq(countdown(61), 'en 2 min', '61 s');
eq(countdown(3600), 'en 1 h', 'una hora');
eq(countdown(68 * 60), 'en 1 h 8 min', 'h y min');
eq(countdown(48 * 3600), 'en 2 d', 'días exactos');
eq(countdown(49 * 3600), 'en 2 d 1 h', 'días y horas');
eq(countdown(43 * 3600 + 30 * 60), 'en 1 d 19 h', 'días y horas sin minutos');
eq(countdown(24 * 3600 - 1), 'en 1 d', '23:59:59 redondea a 1 d');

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
