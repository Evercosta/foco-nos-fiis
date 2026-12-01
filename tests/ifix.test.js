import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseIfixPortfolio } from '../src/services/ifix.service.js';

// Resposta no formato da B3 com `count` fundos fictícios; a participação
// cresce com o índice, então o último fundo é o maior.
function fakeB3Response(count, overrides = {}) {
    return {
        header: { date: '30/11/26' },
        results: Array.from({ length: count }, (_, i) => ({
            cod: `TST${String.fromCharCode(65 + (i % 26))}${String(10 + Math.floor(i / 26)).padStart(2, '0')}`,
            asset: `FII TESTE ${i}`,
            part: `${(i + 1) / 10}`.replace('.', ',')
        })),
        ...overrides
    };
}

test('seleciona os N maiores por participação, em ordem', () => {
    const result = parseIfixPortfolio(fakeB3Response(60), 50);

    assert.equal(result.referenceDate, '2026-11-30');
    assert.equal(result.totalInIndex, 60);
    assert.equal(result.funds.length, 50);
    assert.equal(result.funds[0].ranking, 1);
    assert.equal(result.funds[0].part, 6);   // '6,0' -> maior participação
    assert.equal(result.funds[49].part, 1.1); // 50º maior
});

test('converte números no formato brasileiro', () => {
    const data = fakeB3Response(3);
    data.results[0].part = '1.234,567';

    const result = parseIfixPortfolio(data, 3);

    assert.equal(result.funds[0].part, 1234.567);
});

test('recusa resposta com menos fundos que o necessário', () => {
    assert.throws(() => parseIfixPortfolio(fakeB3Response(40), 50), /apenas 40/);
});

test('recusa resposta sem lista, com ticker inválido ou sem data', () => {
    assert.throws(() => parseIfixPortfolio({}, 50), /sem a lista/);

    const badTicker = fakeB3Response(60);
    badTicker.results[5].cod = 'ABC';
    assert.throws(() => parseIfixPortfolio(badTicker, 50), /formato inesperado/);

    assert.throws(
        () => parseIfixPortfolio(fakeB3Response(60, { header: {} }), 50),
        /data de referência/
    );
});
