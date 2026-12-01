import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    validateDecision,
    extractNumbers,
    sanitizeHashtags,
    buildFinalCaption,
    cleanHeadline
} from '../src/services/editorial-validation.js';

import { DISCLAIMER } from '../src/config/editorial-rules.js';

const ARTICLE = {
    id: 10,
    ticker: 'HGRE11',
    title: 'HGRE11 compra fatia de prédio do Nubank e o Spot Leblon',
    source: 'SpaceMoney',
    sourceUrl: 'https://exemplo.com/hgre11',
    publishedAt: '2026-11-30 10:00:00',
    content:
        'O fundo imobiliário HGRE11 anunciou a aquisição de participação em dois imóveis, ' +
        'num investimento total de R$ 205,4 milhões. Segundo fato relevante, a operação ' +
        'inclui 50% do edifício ocupado pelo Nubank em São Paulo e o Spot Leblon, no Rio de Janeiro. ' +
        'A gestora estima impacto positivo de R$ 0,05 por cota nos rendimentos mensais.'
};

function baseDecision(overrides = {}) {
    return {
        decision: 'select',
        news_id: 10,
        ticker: 'HGRE11',
        justification: 'Aquisição relevante com impacto nos rendimentos.',
        repeat_justification: '',
        facts: [
            {
                fact: 'Investimento total de R$ 205,4 milhões em dois imóveis.',
                evidence: 'num investimento total de R$ 205,4 milhões'
            },
            {
                fact: 'Impacto estimado de R$ 0,05 por cota.',
                evidence: 'A gestora estima impacto positivo de R$ 0,05 por cota'
            }
        ],
        headline: 'HGRE11 investe R$ 205,4 milhões em prédio do Nubank e no Spot Leblon',
        caption:
            'O HGRE11 anunciou a compra de participação em dois imóveis, num total de R$ 205,4 milhões.\n\n' +
            'A operação inclui 50% do edifício ocupado pelo Nubank e o Spot Leblon.\n\n' +
            'A gestora estima impacto de R$ 0,05 por cota nos rendimentos mensais.',
        hashtags: ['HGRE11', '#FundosImobiliários', 'lajes corporativas', '#hgre11', '#Aquisição'],
        ...overrides
    };
}

function validate(decision, extra = {}) {
    return validateDecision({
        decision,
        candidates: new Map([[ARTICLE.id, ARTICLE]]),
        universe: new Set(['HGRE11', 'HGLG11']),
        recentTickers: [],
        windowStart: '2026-11-30 00:00:00',
        now: '2026-11-30 19:00:00',
        ...extra
    });
}

test('aprova decisão correta e monta a legenda final', () => {
    const result = validate(baseDecision());

    assert.deepEqual(result.errors, []);
    assert.equal(result.ok, true);
    assert.ok(result.content.caption.includes('Fonte: SpaceMoney'));
    assert.ok(result.content.caption.includes(DISCLAIMER));
    // Hashtags no final, sem repetidas.
    assert.ok(result.content.caption.endsWith('#HGRE11 #FundosImobiliários #lajescorporativas #Aquisição'));
});

test('reprova número que não está no artigo', () => {
    const result = validate(baseDecision({
        caption: 'O HGRE11 investiu R$ 210 milhões em dois imóveis.'
    }));

    assert.equal(result.ok, false);
    assert.match(result.errors.join(' '), /Números ausentes do artigo: 210/);
});

test('reprova evidência que não está literalmente no artigo', () => {
    const decision = baseDecision();
    decision.facts[0].evidence = 'investimento de cerca de R$ 205 milhões';

    const result = validate(decision);

    assert.equal(result.ok, false);
    assert.match(result.errors.join(' '), /Fato 1: a evidência não foi encontrada/);
});

test('reprova linguagem de recomendação', () => {
    const result = validate(baseDecision({
        caption: 'Vale a pena ficar de olho: o HGRE11 investiu R$ 205,4 milhões.'
    }));

    assert.equal(result.ok, false);
    assert.match(result.errors.join(' '), /recomendação/);
});

test('reprova notícia que não estava entre as candidatas', () => {
    const result = validate(baseDecision({ news_id: 999 }));

    assert.equal(result.ok, false);
    assert.match(result.errors[0], /não estava entre as candidatas/);
});

test('reprova ticker trocado e notícia fora da janela', () => {
    const result = validate(baseDecision({ ticker: 'HGLG11' }), {
        windowStart: '2026-11-30 12:00:00'
    });

    assert.equal(result.ok, false);
    assert.match(result.errors.join(' '), /difere do ticker/);
    assert.match(result.errors.join(' '), /fora da janela/);
});

test('repetição de fundo exige justificativa', () => {
    const recent = { recentTickers: ['HGRE11'] };

    assert.equal(validate(baseDecision(), recent).ok, false);

    const justified = validate(baseDecision({
        repeat_justification: 'Aquisição de R$ 205,4 milhões muda o portfólio do fundo.'
    }), recent);

    assert.equal(justified.ok, true);
});

test('números de tickers e hashtags não contam como números citados', () => {
    assert.deepEqual(extractNumbers('HGLG11 paga R$ 1,17 por cota #HGLG11'), ['1,17']);
});

test('hashtags: limpa, remove repetidas e limita a 5', () => {
    assert.deepEqual(
        sanitizeHashtags(['#FII', 'fii', 'renda mensal', '#a', '##Logística', 'X1', 'Y2', 'Z3']),
        ['#FII', '#rendamensal', '#Logística', '#X1', '#Y2']
    );
});

test('legenda final no formato do perfil, sem linha vazia no fim', () => {
    const caption = buildFinalCaption({
        ticker: 'HGLG11',
        headline: 'Dividendo de R$ 1,17 é mantido',
        caption: 'Texto.',
        source: 'Fiis',
        hashtags: []
    });

    assert.equal(
        caption,
        `📊 HGLG11: Dividendo de R$ 1,17 é mantido\n\nTexto.\n\nFonte: Fiis\n\n${DISCLAIMER}`
    );
});

test('manchete perde o ticker do início (ele vai na etiqueta da arte)', () => {
    assert.equal(cleanHeadline('HGRE11 investe R$ 205,4 milhões', 'HGRE11'), 'Investe R$ 205,4 milhões');
    assert.equal(cleanHeadline('FII HGLG11: dividendo mantido', 'HGLG11'), 'Dividendo mantido');
    assert.equal(cleanHeadline('Resultado sobe 22,3%', 'HGLG11'), 'Resultado sobe 22,3%');

    const result = validate(baseDecision());

    assert.ok(result.content.caption.startsWith('📊 HGRE11: Investe R$ 205,4 milhões'));
});
