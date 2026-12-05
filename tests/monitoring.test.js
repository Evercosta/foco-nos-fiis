import { test } from 'node:test';
import assert from 'node:assert/strict';

import { countBusinessDaysAfter } from '../src/utils/calendar.js';
import { buildAttention } from '../src/services/status.service.js';
import { buildPingUrl, buildReport, createMonitor } from '../src/services/monitor.service.js';

// --- Dias úteis sem publicar -------------------------------------------------

test('dias úteis: conta depois da data inicial até a final, sem fim de semana', () => {
    // Sexta 04/12 → terça 08/12: segunda e terça.
    assert.equal(countBusinessDaysAfter('2026-12-04', '2026-12-08'), 2);
    assert.equal(countBusinessDaysAfter('2026-12-04', '2026-12-04'), 0);
    assert.equal(countBusinessDaysAfter('2026-12-04', '2026-12-06'), 0);
});

test('dias úteis: pula feriados da B3', () => {
    // Quarta 23/12 → segunda 28/12: 24 e 25 fechados, 26 e 27 fim de semana.
    assert.equal(countBusinessDaysAfter('2026-12-23', '2026-12-28'), 1);
});

// --- Pontos de atenção -------------------------------------------------------

const NOW = new Date('2026-12-08T22:30:00Z');

test('atenção: tudo certo = lista vazia', () => {
    assert.deepEqual(buildAttention({
        lastRun: { id: 9, run_date: '2026-12-08', status: 'published' },
        lastPublicationDate: '2026-12-08',
        lastRunDate: '2026-12-08',
        token: { flavor: 'facebook', expiresAt: new Date('9999-12-31T00:00:00Z'), neverExpires: true },
        ifixUpdatedAt: new Date('2026-11-20T12:00:00Z'),
        now: NOW
    }), []);
});

test('atenção: execução travada em publishing e última execução com falha', () => {
    const items = buildAttention({
        pendingRun: { id: 7, run_date: '2026-12-07' },
        lastRun: { id: 8, run_date: '2026-12-08', status: 'failed', message: 'Gemini fora do ar' },
        now: NOW
    });

    assert.equal(items.length, 2);
    assert.match(items[0], /#7.*publishing/);
    assert.match(items[1], /#8.*Gemini fora do ar/);
});

test('atenção: a partir de 3 dias úteis seguidos sem publicar', () => {
    const base = { lastRunDate: '2026-12-08', now: NOW };

    // Quinta 03/12 → terça 08/12: sexta, segunda e terça.
    assert.match(buildAttention({ ...base, lastPublicationDate: '2026-12-03' })[0], /^3 dias úteis/);
    assert.deepEqual(buildAttention({ ...base, lastPublicationDate: '2026-12-04' }), []);
});

test('atenção: chave do Instagram perto de expirar ou expirada', () => {
    const soon = buildAttention({
        token: { expiresAt: new Date('2026-12-12T00:00:00Z'), neverExpires: false },
        now: NOW
    });
    assert.match(soon[0], /expira em 3 dia/);

    const expired = buildAttention({
        token: { expiresAt: new Date('2026-12-01T00:00:00Z'), neverExpires: false },
        now: NOW
    });
    assert.match(expired[0], /expirou/);

    assert.deepEqual(buildAttention({
        token: { expiresAt: new Date('2027-03-01T00:00:00Z'), neverExpires: false },
        now: NOW
    }), []);
});

test('atenção: lista do IFIX sem atualizar há mais de 44 dias', () => {
    assert.match(
        buildAttention({ ifixUpdatedAt: new Date('2026-10-01T12:00:00Z'), now: NOW })[0],
        /IFIX/
    );
    assert.deepEqual(buildAttention({ ifixUpdatedAt: new Date('2026-11-01T12:00:00Z'), now: NOW }), []);
});

// --- Aviso ao monitoramento --------------------------------------------------

const HC = 'https://hc-ping.com/1f2e3d4c-0000-4000-8000-000000000000';

test('monitoramento: endereços de início, sucesso e falha', () => {
    assert.equal(buildPingUrl(HC, 'start', 'abc'), `${HC}/start?rid=abc`);
    assert.equal(buildPingUrl(`${HC}/`, 'success'), HC);
    assert.equal(buildPingUrl(HC, 'fail'), `${HC}/fail`);
    assert.throws(() => buildPingUrl(HC, 'outro'));
});

test('monitoramento: texto do aviso', () => {
    assert.equal(
        buildReport({ runDate: '2026-12-08', status: 'published', message: 'HGLG11: manchete' }),
        '2026-12-08: published\nHGLG11: manchete'
    );

    assert.match(
        buildReport({ runDate: '2026-12-08', status: 'no_news', attention: ['3 dias úteis'] }),
        /Precisa de atenção:\n- 3 dias úteis$/
    );
});

function withEnv(value, fn) {
    const original = process.env.HEALTHCHECK_URL;

    if (value === undefined) delete process.env.HEALTHCHECK_URL;
    else process.env.HEALTHCHECK_URL = value;

    try {
        return fn();
    } finally {
        if (original === undefined) delete process.env.HEALTHCHECK_URL;
        else process.env.HEALTHCHECK_URL = original;
    }
}

test('monitoramento: desligado sem HEALTHCHECK_URL ou com endereço sem https', async () => {
    const calls = [];
    const fetchImpl = async url => { calls.push(url); return { ok: true }; };

    for (const value of [undefined, '', 'http://hc-ping.com/x', 'não é url']) {
        const monitor = withEnv(value, () => createMonitor({ fetchImpl, log: () => {} }));

        assert.equal(monitor.enabled, false);
        assert.equal(await monitor.fail('x'), false);
    }

    assert.equal(calls.length, 0);
});

test('monitoramento: envia o aviso e tenta de novo uma vez em caso de erro', async () => {
    const calls = [];
    let failFirst = true;

    const fetchImpl = async (url, options) => {
        calls.push({ url, body: options.body });

        if (failFirst) {
            failFirst = false;
            throw new Error('rede');
        }

        return { ok: true };
    };

    const monitor = withEnv(HC, () => createMonitor({ fetchImpl, log: () => {} }));

    assert.equal(await monitor.fail('falhou'), true);
    assert.equal(calls.length, 2);
    assert.match(calls[1].url, /\/fail\?rid=/);
    assert.equal(calls[1].body, 'falhou');
});

test('monitoramento: nunca lança erro, mesmo com o serviço fora do ar', async () => {
    const fetchImpl = async () => { throw new Error('fora do ar'); };
    const monitor = withEnv(HC, () => createMonitor({ fetchImpl, log: () => {} }));

    assert.equal(await monitor.success('ok'), false);
});
