// Tests de la lógica pura. Se ejecutan sin GNOME Shell:
//   gjs -m tests/logic.test.js
import System from 'system';

import {
    attendeeList, avatarColor, avatarRow, barState, calendarChanged, cardLabel, countdown, dayOffset, dayTimeline,
    dndAction, dueReminders, durationText, followOf, followUpText, groupByDay, hhmm, inMeeting, initials, isDeclined,
    isFollowing, isFollowUp, meetingLink, minutesUntil, placeName, refreshAllowed, reminderKey, reminderText,
    selectEvents, serviceName, startOfDay, timeRange, truncate, validColor, Debouncer, DEFAULT_DURATION_MIN,
    EDS_CALENDAR_IFACE, MAX_EVENTS, REFRESH_MIN_SECS,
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
const reunion = [{title: 'Revisión', start: r1630, end: r1630 + 2700, link: 'https://meet.google.com/abc'}];
const bar = (evs, now, opts) => barState(evs, now, opts).text;
eq(bar(reunion, at(16, 0, 0)), 'Revisión en 30 min', 'reloj 16:00, a las 16:00:00');
eq(bar(reunion, at(16, 0, 59)), 'Revisión en 30 min', 'reloj 16:00, a las 16:00:59');
eq(bar(reunion, at(15, 59, 59)), 'Revisión en 31 min', 'reloj 15:59, a las 15:59:59');
eq(bar(reunion, at(16, 29, 59)), 'Revisión en 1 min', 'último segundo antes de empezar');
eq(bar(reunion, at(16, 30, 0)), 'Unirse · Revisión', 'a las 16:30:00 en punto, Unirse');
eq(bar(reunion, at(16, 34, 59)), 'Unirse · Revisión', 'Unirse hasta el final del minuto 16:34');
eq(bar(reunion, at(16, 35, 0)), 'Revisión · quedan 40 min', 'a las 16:35:00 pasa a en curso');
eq(bar([{...reunion[0], start: r1630 + 86400 + 3600}], at(16, 0, 59), {format: 'full'}),
    'Sin reuniones hoy', 'mañana: día libre también en formato completo');
eq(bar([{...reunion[0], start: r1630 + 3600, end: r1630 + 5400}], at(16, 0, 59), {format: 'full'}),
    'Revisión en 1 h 30 min', 'formato completo: horas y minutos con la misma cuenta por minutos');
// Un inicio con segundos (los eventos ficticios de tests/fixtures lo tienen) también va por
// minuto del reloj: antes daba 31 por redondear hacia arriba los segundos sobrantes.
eq(bar([{...reunion[0], start: r1630 + 17}], at(16, 0, 0)), 'Revisión en 30 min',
    'inicio a las 16:30:17: cuenta el minuto 16:30');
eq(bar([{...reunion[0], start: r1630 + 17}], at(16, 30, 0)), 'Unirse · Revisión',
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

// --- Barra superior: los ocho estados ---
const ev2 = (title, h, m, durMin, extra = {}) => {
    const start = at(h, m, 0);
    return {title, start, end: start + durMin * 60, link: null, color: null, ...extra};
};
const MEET = 'https://meet.google.com/abc';
const plan = ev2('Planificación', 16, 30, 45, {link: MEET, color: '#3584e4'});
const daily = ev2('Daily', 17, 15, 15, {link: 'https://zoom.us/j/1', color: '#f6d32d'});
let st;
const pick = (s, keys) => keys.map(k => s[k]);

st = barState([plan], at(14, 12, 0));
eq(pick(st, ['kind', 'text', 'icon', 'style']), ['later', 'Planificación · 16:30', 'x-office-calendar-symbolic', 'quiet'],
    'con tiempo: la hora, no la cuenta atrás');
eq(bar([plan], at(14, 12, 0), {format: 'full'}), 'Planificación en 2 h 18 min', 'con tiempo, formato completo');
eq(barState([plan], at(15, 29, 0)).kind, 'later', '61 min: aún con tiempo');

st = barState([plan], at(16, 5, 0));
eq(pick(st, ['kind', 'text', 'icon', 'dot']), ['soon', 'Planificación en 25 min', 'alarm-symbolic', false], 'se acerca');
eq(barState([plan], at(15, 30, 0)).kind, 'soon', '60 min: se acerca');
eq(barState([plan], at(16, 19, 0)).kind, 'soon', '11 min: se acerca');

st = barState([plan], at(16, 26, 0));
eq(pick(st, ['kind', 'text', 'style', 'dot']), ['imminent', 'Planificación en 4 min', 'amber', true], 'ya casi');
eq(barState([plan], at(16, 20, 0)).kind, 'imminent', '10 min: ya casi');

st = barState([plan], at(16, 30, 10));
eq(pick(st, ['kind', 'text', 'icon', 'style', 'join']),
    ['join', 'Unirse · Planificación', 'camera-video-symbolic', 'join', MEET], 'empieza ya');
eq(barState([plan], at(16, 31, 0), {joined: MEET}).kind, 'ongoing', 'tras unirse, en curso');
eq(barState([{...plan, link: null}], at(16, 30, 0)).kind, 'ongoing', 'sin enlace no hay Unirse');

st = barState([plan], at(16, 42, 0));
eq(pick(st, ['kind', 'text', 'join']), ['ongoing', 'Planificación · quedan 33 min', null], 'en curso');
eq(Math.round(st.progress * 100), 27, 'progreso: 12 de 45 min');
eq(barState([{...plan, link: null}], at(16, 42, 0)).icon, 'x-office-calendar-symbolic',
    'en curso sin enlace: icono de calendario');
eq(bar([plan], at(17, 14, 30)), 'Planificación · quedan 1 min', 'último minuto');
eq(barState([plan], at(16, 5, 0)).progress, null, 'sin progreso si no está en curso');

st = barState([plan, daily], at(17, 6, 0));
eq(pick(st, ['kind', 'text', 'icon', 'style', 'follow', 'card']),
    ['followup', 'Termina 17:15 → Daily', 'go-next-symbolic', 'amber', 1, 1], 'seguidas: 9 min antes de acabar');
eq(barState([plan, daily], at(17, 4, 0)).kind, 'ongoing', 'seguidas: a 11 min aún en curso');
eq(barState([plan, {...daily, start: daily.start + 60}], at(17, 6, 0)).kind, 'imminent',
    'con 1 min de hueco no es seguida');
eq(bar([plan, daily], at(17, 15, 0)), 'Unirse · Daily', 'al acabar, Unirse a la siguiente');

st = barState([], at(9, 10, 0));
eq(pick(st, ['kind', 'text', 'icon', 'style', 'event', 'card']),
    ['free', 'Sin reuniones hoy', 'object-select-symbolic', 'muted', -1, -1], 'día libre');
const manana = {...plan, start: plan.start + 86400, end: plan.end + 86400};
eq(pick(barState([manana], at(9, 10, 0)), ['kind', 'card']), ['free', 0],
    'solo mañana: día libre, y la tarjeta enseña la de mañana');

eq(bar([plan], at(16, 5, 0), {format: 'compact'}), '25 min', 'compacto: se acerca');
eq(bar([plan], at(14, 12, 0), {format: 'compact'}), '16:30', 'compacto: con tiempo');
eq(bar([plan], at(16, 42, 0), {format: 'compact'}), '33 min', 'compacto: en curso');
eq(bar([plan], at(16, 30, 0), {format: 'compact'}), 'Unirse', 'compacto: empieza ya');
eq(bar([plan, daily], at(17, 6, 0), {format: 'compact'}), '17:15', 'compacto: seguidas');
eq(bar([], at(9, 10, 0), {format: 'compact'}), '', 'compacto: día libre, solo el icono');
eq(barState([plan], at(16, 5, 0), {format: 'compact'}).label, 'Planificación en 25 min',
    'compacto: el texto entero sigue para el lector de pantalla');

const largo = ev2('Bloque de concentración', 13, 0, 300);
eq(barState([largo, plan], at(16, 25, 0)).kind, 'imminent', 'una reunión a punto gana a un bloque largo en curso');
eq(barState([largo, plan], at(16, 0, 0)).kind, 'ongoing', 'en curso gana a una que se acerca');
eq(bar([{...plan, title: 'Revisión trimestral de objetivos con dirección'}], at(15, 38, 0)),
    'Revisión trimestral de objet… en 52 min', 'título truncado a 28');

eq(barState([plan, daily], at(16, 50, 0)).joinTarget, 0, 'atajo: la reunión en curso');
eq(barState([plan, daily], at(17, 10, 0)).joinTarget, 1, 'atajo: a punto de acabar, la de detrás');
eq(barState([{...plan, link: null}, daily], at(16, 50, 0)).joinTarget, 1,
    'atajo: en curso sin enlace, la siguiente con enlace');
eq(barState([plan, daily], at(16, 30, 0)).joinTarget, 0, 'atajo: la que empieza');
eq(barState([], at(9, 0, 0)).joinTarget, -1, 'atajo: nada');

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

// --- Servicio, ubicación y asistentes ---
eq(serviceName('https://meet.google.com/abc'), 'Google Meet', 'servicio: Meet');
eq(serviceName('https://acme.zoom.us/j/1'), 'Zoom', 'servicio: Zoom');
eq(serviceName('https://teams.live.com/meet/1'), 'Microsoft Teams', 'servicio: Teams personal');
eq(serviceName(null), null, 'servicio: sin enlace');
eq(placeName('Sala Norte'), 'Sala Norte', 'ubicación: sala');
eq(placeName('https://zoom.us/j/1'), null, 'ubicación: un enlace no es un sitio');
eq(placeName('Sala 2, https://meet.google.com/x'), 'Sala 2', 'ubicación: sala con enlace');
eq(placeName('  '), null, 'ubicación vacía');

eq(initials('Dereck Cepeda', ''), 'DC', 'iniciales: nombre y apellido');
eq(initials('María José García López'), 'ML', 'iniciales: primera y última palabra, como Adw.Avatar');
eq(initials('Íñigo'), 'Í', 'iniciales: una palabra, una letra');
eq(initials('', 'mailto:juan.esteban@empresa.com'), 'JE', 'iniciales: sin nombre, del correo');
eq(initials('ana@empresa.com', ''), 'A', 'iniciales: el nombre es un correo');
eq(initials('Ana Ruiz (Externa)'), 'AR', 'iniciales: sin lo que va entre paréntesis');
eq(initials('', ''), '?', 'iniciales: nada');
eq(initials('García López, María'), 'ML', 'iniciales: «Apellidos, Nombre» de Outlook');
eq(initials('😀 luis'), 'L', 'iniciales: se salta lo que no son letras');
eq(avatarColor('ana@x.com'), avatarColor('ana@x.com'), 'color de avatar estable');
eq(/^#[0-9a-f]{6}$/.test(avatarColor('')), true, 'color de avatar sin clave');

const asist = attendeeList([
    {email: 'mailto:dereck@empresa.com', name: 'Dereck Cepeda', partstat: 'ACCEPTED'},
    {email: 'mailto:DERECK@empresa.com', name: 'Dereck', partstat: 'ACCEPTED'},
    {email: 'mailto:sala@resource.calendar.google.com', name: 'Sala Norte', cutype: 'ROOM'},
    {email: 'mailto:no@empresa.com', name: 'No Viene', partstat: 'DECLINED'},
    {email: 'mailto:juan.esteban@empresa.com'},
]);
eq(asist.map(a => [a.name, a.initials]), [['Dereck Cepeda', 'DC'], ['juan.esteban@empresa.com', 'JE']],
    'asistentes: sin salas, rechazados ni repetidos');
eq(avatarRow([1, 2, 3, 4, 5, 6].map(n => ({n}))).more, 3, 'avatares: +3');
eq(avatarRow([{n: 1}]), {shown: [{n: 1}], more: 0}, 'avatares: sin +N');

const rico = selectEvents([ev({
    texts: [null, 'Sala Norte', 'https://meet.google.com/abc'], location: 'Sala Norte',
    calendar: ' Trabajo ', calendarId: 'src1', rid: '20261204T163000Z',
    attendees: [{email: 'mailto:a@x.com', name: 'Ana Ruiz'}],
})], NOW)[0];
eq([rico.service, rico.place, rico.calendar, rico.calendarId, rico.rid, rico.attendees[0].initials],
    ['Google Meet', 'Sala Norte', 'Trabajo', 'src1', '20261204T163000Z', 'AR'], 'selectEvents: datos nuevos');
eq(selectEvents([ev({end: NOW + 600})], NOW)[0].end, NOW + 600 + DEFAULT_DURATION_MIN * 60,
    'sin hora de fin: 30 min');
eq(selectEvents([ev({start: NOW - 7200, end: NOW - 3600})], NOW, NOW - 86400).length, 1,
    'las terminadas hoy se quedan para la línea del día');
eq(selectEvents([
    ev({uid: 'pasada', start: NOW - 7200, end: NOW - 3600}),
    ...Array.from({length: 20}, (_, i) => ev({uid: `u${i}`, start: NOW + 60 * (i + 1)})),
], NOW, NOW - 86400).length, MAX_EVENTS + 1, 'el máximo de 12 cuenta solo las que no han terminado');

// --- Seguidas, tarjeta y horas ---
eq(isFollowUp(plan, daily), true, 'seguida: empieza al acabar');
eq(isFollowUp(daily, plan), false, 'seguida: no al revés');
eq(isFollowUp(plan, {...daily, start: daily.start + 60}), false, 'seguida: con hueco no');
eq(isFollowUp(plan, {...daily, start: daily.start + 30}), true, 'seguida: mismo minuto del reloj');
eq(followOf([plan, daily], 0), 1, 'followOf');
eq(followOf([plan, daily], -1), -1, 'followOf sin reunión');
eq([isFollowing([plan, daily], 0), isFollowing([plan, daily], 1)], [false, true], 'etiqueta «Seguida»');

eq(durationText(45), '45 min', 'duración: minutos');
eq(durationText(60), '1 h', 'duración: hora');
eq(durationText(90), '1 h 30 min', 'duración: hora y minutos');
eq(hhmm(at(9, 5, 0)), '09:05', 'hora con ceros');
eq(timeRange(plan), '16:30 – 17:15 · 45 min', 'rango de la tarjeta');
eq(cardLabel(plan, at(16, 5, 0)), 'Siguiente · en 25 min', 'etiqueta de la tarjeta');
eq(cardLabel(plan, at(16, 42, 0)), 'Ahora · quedan 33 min', 'etiqueta de la tarjeta en curso');
eq(startOfDay(at(16, 5, 0)), at(0, 0, 0), 'inicio del día');

// --- Línea del día y tiempo libre ---
const r3 = x => Math.round(x * 1000) / 1000;
const cliente = ev2('Llamada con cliente', 18, 15, 45, {color: '#ffa348'});
const dia = [ev2('Revisión', 10, 0, 30, {color: '#62a0ea'}), plan, daily, cliente];
let tl = dayTimeline(dia, at(16, 5, 0));
eq(tl.label, 'Hoy, 9:00 a 19:00', 'línea del día: de 9 a 19');
eq(tl.blocks.map(b => [r3(b.left), r3(b.width), b.color]),
    [[0.1, 0.05, '#62a0ea'], [0.75, 0.075, '#3584e4'], [0.825, 0.025, '#f6d32d'], [0.925, 0.075, '#ffa348']],
    'línea del día: bloques con su color');
eq(r3(tl.now), 0.708, 'línea del día: marca de ahora');
eq(tl.free, {busy: false, text: 'Libre 25 min'}, 'libre hasta la siguiente');
eq(dayTimeline(dia, at(16, 50, 0)).free, {busy: true, text: 'Libre desde las 17:30'},
    'ocupado: encadena las seguidas');
eq(dayTimeline(dia, at(14, 0, 0)).free.text, 'Libre 2 h 30 min', 'libre en horas');
tl = dayTimeline(dia, at(19, 30, 0));
eq([tl.label, tl.free.text], ['Hoy, 9:00 a 20:00', 'Libre el resto del día'], 'tarde: el rango llega hasta ahora');
eq(dayTimeline([ev2('Temprano', 7, 30, 30), ev2('Tarde', 20, 0, 90)], at(12, 0, 0)).label, 'Hoy, 7:00 a 22:00',
    'el rango se abre para que quepan todas');
eq(dayTimeline([], at(12, 0, 0)), null, 'sin reuniones hoy, sin línea');
eq(dayTimeline([manana], at(12, 0, 0)), null, 'solo mañana, sin línea');
const deAyer = {title: 'Noche', start: at(23, 0, 0) - 86400, end: at(1, 0, 0), color: null};
eq(dayTimeline([deAyer], at(0, 30, 0)).label, 'Hoy, 0:00 a 19:00', 'la que viene de ayer empieza a las 0:00');
eq(dayTimeline([deAyer], at(0, 30, 0)).blocks[0].left, 0, 'y su bloque empieza al principio');

// --- Avisos ---
const plan2 = {...plan, uid: 'plan', service: 'Google Meet', attendees: asist.concat(asist, asist)};
const daily2 = {...daily, uid: 'daily'};
const kinds = (evs, now, opts, sent) => dueReminders(evs, now, opts, sent).map(r => [r.kind, r.index]);
eq(kinds([plan2], at(16, 29, 0)), [['start', 0]], 'aviso 1 min antes');
eq(kinds([plan2], at(16, 28, 0)), [], 'a 2 min, con 1 de antelación, aún no');
eq(kinds([plan2], at(16, 26, 0), {before: 5}), [['start', 0]], 'con 5 de antelación, a 4 min (la sesión empezó tarde)');
eq(kinds([plan2], at(16, 30, 0), {before: 5}), [], 'ya empezada, sin aviso de inicio');
eq(kinds([plan2], at(16, 29, 0), {before: 0}), [], 'antelación 0: sin aviso');
eq(kinds([plan2], at(16, 29, 0), {}, new Set([reminderKey('start', plan2)])), [], 'no se repite');
eq(kinds([plan2, daily2], at(17, 10, 0)), [['followup', 0]], 'seguida: 5 min antes de acabar');
eq(kinds([plan2, daily2], at(17, 9, 0)), [], 'seguida: a 6 min, aún no');
eq(kinds([plan2, daily2], at(17, 14, 0)), [['followup', 0], ['start', 1]], 'último minuto: los dos avisos');
eq(kinds([plan2, daily2], at(17, 10, 0), {backToBack: false}), [], 'seguida desactivada');
eq(kinds([plan2, {...daily2, start: daily2.start + 60}], at(17, 10, 0)), [], 'con hueco no hay aviso de seguida');
eq(dueReminders([plan2, daily2], at(17, 10, 0))[0].follow, 1, 'el aviso de seguida sabe cuál viene');

eq(reminderText(plan2, at(16, 29, 0)), {title: 'Planificación en 1 min', body: '16:30 · Google Meet · 6 asistentes'},
    'texto del aviso');
eq(reminderText({...plan2, service: null, place: 'Sala Norte', attendees: [asist[0]]}, at(16, 31, 0)),
    {title: 'Planificación ha empezado', body: '16:30 · Sala Norte · 1 asistente'}, 'aviso recordado tras empezar');
eq(reminderText({...plan2, service: null, attendees: []}, at(16, 25, 0)).body, '16:30', 'aviso sin más datos');
eq(followUpText(plan2, daily2, at(17, 10, 0)),
    {title: 'Quedan 5 min · después, Daily', body: 'Daily empieza a las 17:15, sin hueco entre medias'},
    'texto del aviso de seguida');

// --- No molestar ---
eq([inMeeting([plan], at(16, 29, 0)), inMeeting([plan], at(16, 30, 0)), inMeeting([plan], at(17, 15, 0))],
    [false, true, false], 'en reunión desde el minuto de inicio hasta el fin');
eq(dndAction({enabled: true, meeting: true, active: false}), 'on', 'No molestar: se pone al entrar');
eq(dndAction({enabled: true, meeting: true, active: true}), null, 'No molestar: ya puesto');
eq(dndAction({enabled: true, meeting: false, active: true}), 'restore', 'No molestar: se quita al acabar');
eq(dndAction({enabled: false, meeting: true, active: true}), 'restore', 'No molestar: se quita al desactivar la opción');
eq(dndAction({enabled: false, meeting: true, active: false}), null, 'No molestar: opción apagada, no se toca');
eq(dndAction({enabled: true, meeting: false, active: false}), null, 'No molestar: fuera de reunión, no se toca');

// --- Refresco forzado al abrir el menú ---
eq(REFRESH_MIN_SECS, 60, 'como mucho un refresco por minuto');
eq(refreshAllowed(null, T0), true, 'el primero siempre');
eq(refreshAllowed(T0, T0 + 59), false, 'a los 59 s, no');
eq(refreshAllowed(T0, T0 + 60), true, 'al minuto, sí');
eq(refreshAllowed(T0, T0 + 10, 5), true, 'con otro intervalo');
eq(refreshAllowed(T0, T0 - 3600), true, 'si el reloj va hacia atrás (cambio de hora a mano), no se bloquea');

// --- Cambios de Evolution Data Server por D-Bus ---
eq(calendarChanged(EDS_CALENDAR_IFACE, {Revision: 'x'}), true, 'cambia la revisión de un calendario');
eq(calendarChanged(EDS_CALENDAR_IFACE, {Online: true}), false, 'otra propiedad no cuenta');
eq(calendarChanged(EDS_CALENDAR_IFACE, {}, ['Revision']), true, 'revisión invalidada');
eq(calendarChanged('org.gnome.evolution.dataserver.AddressBook', {Revision: 'x'}), false, 'libreta de direcciones, no');
eq(calendarChanged(EDS_CALENDAR_IFACE, null), false, 'sin datos');

// --- Agrupación de avisos (debounce) con un reloj falso ---
function fakeTimers() {
    let t = 0, next = 1;
    const timers = new Map();
    return {
        now: () => t,
        schedule: (ms, fn) => {
            const id = next++;
            timers.set(id, {at: t + ms, fn});
            return id;
        },
        cancel: id => timers.delete(id),
        /** Avanza el reloj y dispara lo que toque, en orden. */
        advance(ms) {
            const end = t + ms;
            for (;;) {
                const due = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
                if (!due)
                    break;
                timers.delete(due[0]);
                t = due[1].at;
                due[1].fn();
            }
            t = end;
        },
        get size() {
            return timers.size;
        },
    };
}
{
    const ft = fakeTimers();
    let runs = 0;
    const d = new Debouncer(() => runs++, {delay: 2000, maxWait: 10000, ...ft});
    d.trigger();
    d.trigger();
    d.trigger();
    eq([runs, d.pending], [0, true], 'debounce: tres avisos seguidos, aún nada');
    ft.advance(1999);
    eq(runs, 0, 'debounce: antes del retardo, nada');
    ft.advance(1);
    eq([runs, d.pending, ft.size], [1, false, 0], 'debounce: una sola lectura y sin temporizadores');
    d.trigger();
    ft.advance(1500);
    d.trigger();
    ft.advance(1500);
    eq(runs, 1, 'debounce: cada aviso nuevo reinicia la espera');
    ft.advance(500);
    eq(runs, 2, 'debounce: y lee 2 s después del último');
}
{
    const ft = fakeTimers();
    let runs = 0;
    const d = new Debouncer(() => runs++, {delay: 2000, maxWait: 10000, ...ft});
    for (let i = 0; i < 12; i++) {
        d.trigger();
        ft.advance(1000);
    }
    eq(runs, 1, 'debounce: con avisos sin parar, lee igualmente a los 10 s');
    ft.advance(2000);
    eq(runs, 2, 'debounce: y otra vez al acabar la ráfaga');
}
{
    const ft = fakeTimers();
    let runs = 0;
    const d = new Debouncer(() => runs++, {delay: 2000, maxWait: 10000, ...ft});
    d.trigger();
    d.cancel();
    ft.advance(5000);
    eq([runs, d.pending, ft.size], [0, false, 0], 'debounce: cancelado (al desactivar), no lee');
}

print(`${passed} correctos, ${failed} fallidos`);
System.exit(failed ? 1 : 0);
