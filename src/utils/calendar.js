import {
    FIXED_CLOSED_DAYS,
    EASTER_OFFSET_CLOSED_DAYS,
    EXTRA_CLOSED_DAYS,
    EXTRA_OPEN_DAYS
} from '../config/b3-holidays.js';

// Fuso operacional do projeto (briefing, seção 8).
export const TIMEZONE = 'America/Sao_Paulo';

// Datas de calendário circulam como texto 'YYYY-MM-DD' e datas/horas como
// 'YYYY-MM-DD HH:mm:ss', ambas no horário de Brasília. Esse é o mesmo
// formato e fuso usados pela conexão MySQL (ver config/database.js).

const dateTimeFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
});

function getSaoPauloParts(instant) {
    const parts = {};

    for (const { type, value } of dateTimeFormatter.formatToParts(instant)) {
        parts[type] = value;
    }

    return parts;
}

// Data atual (ou de um instante) em Brasília: 'YYYY-MM-DD'.
export function getSaoPauloDate(instant = new Date()) {
    const p = getSaoPauloParts(instant);

    return `${p.year}-${p.month}-${p.day}`;
}

// Data e hora em Brasília: 'YYYY-MM-DD HH:mm:ss'.
export function getSaoPauloDateTime(instant = new Date()) {
    const p = getSaoPauloParts(instant);

    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

// Aritmética de datas de calendário feita em UTC puro, sem efeito de fuso.
function parseDate(dateString) {
    const [year, month, day] = dateString.split('-').map(Number);

    return new Date(Date.UTC(year, month - 1, day));
}

function formatDate(date) {
    return date.toISOString().slice(0, 10);
}

export function addDays(dateString, days) {
    const date = parseDate(dateString);

    date.setUTCDate(date.getUTCDate() + days);

    return formatDate(date);
}

// Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano).
export function getEasterSunday(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;

    return formatDate(new Date(Date.UTC(year, month - 1, day)));
}

const closedDaysCache = new Map();

// Conjunto de datas 'YYYY-MM-DD' sem pregão na B3 no ano informado.
export function getB3ClosedDays(year) {
    if (closedDaysCache.has(year)) {
        return closedDaysCache.get(year);
    }

    const easter = getEasterSunday(year);

    const closed = new Set([
        ...FIXED_CLOSED_DAYS.map(monthDay => `${year}-${monthDay}`),
        ...EASTER_OFFSET_CLOSED_DAYS.map(offset => addDays(easter, offset)),
        ...EXTRA_CLOSED_DAYS.filter(date => date.startsWith(`${year}-`))
    ]);

    for (const date of EXTRA_OPEN_DAYS) {
        closed.delete(date);
    }

    closedDaysCache.set(year, closed);

    return closed;
}

// Dia útil = dia de semana com pregão na B3.
export function isBusinessDay(dateString) {
    const weekday = parseDate(dateString).getUTCDay();

    if (weekday === 0 || weekday === 6) {
        return false;
    }

    const year = Number(dateString.slice(0, 4));

    return !getB3ClosedDays(year).has(dateString);
}

// Data do N-ésimo dia útil anterior à data de referência.
export function subtractBusinessDays(dateString, count) {
    let date = dateString;
    let remaining = count;

    while (remaining > 0) {
        date = addDays(date, -1);

        if (isBusinessDay(date)) {
            remaining--;
        }
    }

    return date;
}

// Quantos dias úteis existem depois de startDate até endDate (inclusive).
// Ex.: última publicação na sexta e hoje terça = 2 (segunda e terça).
export function countBusinessDaysAfter(startDate, endDate) {
    let count = 0;

    for (let date = addDays(startDate, 1); date <= endDate; date = addDays(date, 1)) {
        if (isBusinessDay(date)) count++;
    }

    return count;
}

// Início da janela inicial do briefing: últimas 24 horas.
export function getLast24HoursStart(instant = new Date()) {
    return getSaoPauloDateTime(
        new Date(instant.getTime() - 24 * 60 * 60 * 1000)
    );
}

// Início da janela ampliada: 00:00 do N-ésimo dia útil anterior
// (briefing: no máximo cinco dias úteis).
export function getBusinessDaysWindowStart(count, referenceDate = getSaoPauloDate()) {
    return `${subtractBusinessDays(referenceDate, count)} 00:00:00`;
}
