import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    getSaoPauloDate,
    getSaoPauloDateTime,
    getEasterSunday,
    isBusinessDay,
    subtractBusinessDays,
    getLast24HoursStart,
    getBusinessDaysWindowStart
} from '../src/utils/calendar.js';

test('data e hora em Brasília independem do fuso da máquina', () => {
    // 01:30 UTC de 01/12 = 22:30 de 30/11 em Brasília.
    const instant = new Date('2026-12-01T01:30:00Z');

    assert.equal(getSaoPauloDate(instant), '2026-11-30');
    assert.equal(getSaoPauloDateTime(instant), '2026-11-30 22:30:00');
});

test('Domingo de Páscoa', () => {
    assert.equal(getEasterSunday(2025), '2025-04-20');
    assert.equal(getEasterSunday(2026), '2026-04-05');
    assert.equal(getEasterSunday(2027), '2027-03-28');
});

test('feriados da B3 em 2026 não são dias úteis', () => {
    for (const date of [
        '2026-01-01', // Confraternização
        '2026-02-16', // Carnaval (segunda)
        '2026-02-17', // Carnaval (terça)
        '2026-04-03', // Sexta-feira Santa
        '2026-04-21', // Tiradentes
        '2026-06-04', // Corpus Christi
        '2026-11-20', // Consciência Negra
        '2026-12-24', // Véspera de Natal
        '2026-12-31'  // Último dia do ano
    ]) {
        assert.equal(isBusinessDay(date), false, date);
    }
});

test('fim de semana não é dia útil; dia comum é', () => {
    assert.equal(isBusinessDay('2026-11-28'), false); // sábado
    assert.equal(isBusinessDay('2026-11-29'), false); // domingo
    assert.equal(isBusinessDay('2026-11-30'), true);  // segunda
    assert.equal(isBusinessDay('2026-02-18'), true);  // Quarta de Cinzas
});

test('subtrair dias úteis pula fim de semana e feriado', () => {
    assert.equal(subtractBusinessDays('2026-11-30', 1), '2026-11-27');
    assert.equal(subtractBusinessDays('2026-11-30', 5), '2026-11-23');
    // Sexta 20/11 é feriado: o dia útil anterior a 23/11 é quinta 19/11.
    assert.equal(subtractBusinessDays('2026-11-23', 1), '2026-11-19');
});

test('janelas de busca', () => {
    const instant = new Date('2026-11-30T22:00:00Z'); // 19:00 em Brasília

    assert.equal(getLast24HoursStart(instant), '2026-11-29 19:00:00');
    assert.equal(getBusinessDaysWindowStart(5, '2026-11-30'), '2026-11-23 00:00:00');
});
