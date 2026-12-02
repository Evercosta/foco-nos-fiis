import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, utimes, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { requireAdmin } from '../src/middleware/admin-auth.js';
import { planMigrations } from '../src/services/migration-plan.js';
import { deleteOldArtFiles } from '../src/services/retention.service.js';

// --- Rotas administrativas ---------------------------------------------------

function callAdmin({ envToken, header }) {
    const original = process.env.ADMIN_TOKEN;

    if (envToken === undefined) delete process.env.ADMIN_TOKEN;
    else process.env.ADMIN_TOKEN = envToken;

    const result = { status: null, nextCalled: false };

    const req = { get: name => (name.toLowerCase() === 'authorization' ? header : undefined) };
    const res = {
        status(code) { result.status = code; return this; },
        json() { return this; }
    };

    try {
        requireAdmin(req, res, () => { result.nextCalled = true; });
    } finally {
        if (original === undefined) delete process.env.ADMIN_TOKEN;
        else process.env.ADMIN_TOKEN = original;
    }

    return result;
}

const TOKEN = 'x'.repeat(32);

test('rotas administrativas: desligadas sem ADMIN_TOKEN ou com token curto', () => {
    assert.equal(callAdmin({ envToken: undefined, header: `Bearer ${TOKEN}` }).status, 404);
    assert.equal(callAdmin({ envToken: 'curto', header: 'Bearer curto' }).status, 404);
});

test('rotas administrativas: exigem o token correto', () => {
    assert.equal(callAdmin({ envToken: TOKEN, header: undefined }).status, 401);
    assert.equal(callAdmin({ envToken: TOKEN, header: 'Bearer errado' }).status, 401);
    assert.equal(callAdmin({ envToken: TOKEN, header: TOKEN }).status, 401);

    const ok = callAdmin({ envToken: TOKEN, header: `Bearer ${TOKEN}` });
    assert.equal(ok.nextCalled, true);
    assert.equal(ok.status, null);
});

// --- Plano de migrações ------------------------------------------------------

const FILES = ['001_a.sql', '002_b.sql', '003_c.sql'];

test('migrate: banco vazio cria pelo schema e registra todas', () => {
    assert.deepEqual(
        planMigrations({ files: FILES, applied: [], hasTables: false }),
        { action: 'schema', files: FILES }
    );
});

test('migrate: banco montado à mão sem registro é recusado (pede --baseline)', () => {
    const plan = planMigrations({ files: FILES, applied: [], hasTables: true });

    assert.equal(plan.action, 'refuse');
    assert.match(plan.reason, /--baseline/);
});

test('migrate: --baseline marca as pendentes sem executar', () => {
    assert.deepEqual(
        planMigrations({ files: FILES, applied: ['001_a.sql'], hasTables: true, baseline: true }),
        { action: 'baseline', files: ['002_b.sql', '003_c.sql'] }
    );
});

test('migrate: aplica só as pendentes, em ordem', () => {
    assert.deepEqual(
        planMigrations({ files: FILES, applied: ['001_a.sql', '002_b.sql'], hasTables: true }),
        { action: 'apply', files: ['003_c.sql'] }
    );
    assert.deepEqual(
        planMigrations({ files: FILES, applied: FILES, hasTables: true }),
        { action: 'none', files: [] }
    );
});

// --- Limpeza de artes --------------------------------------------------------

test('limpeza: apaga artes antigas, mantém publicadas, recentes e outros arquivos', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'foco-arts-'));
    const now = Date.now();
    const old = new Date(now - 40 * 24 * 60 * 60 * 1000);

    try {
        for (const name of ['antiga.jpg', 'publicada.jpg', 'recente.jpg', 'nota.txt']) {
            await writeFile(join(dir, name), 'x');
        }

        for (const name of ['antiga.jpg', 'publicada.jpg', 'nota.txt']) {
            await utimes(join(dir, name), old, old);
        }

        const deleted = await deleteOldArtFiles({
            dir,
            keep: new Set(['publicada.jpg']),
            days: 30,
            now
        });

        assert.equal(deleted, 1);
        assert.deepEqual((await readdir(dir)).sort(), ['nota.txt', 'publicada.jpg', 'recente.jpg']);

    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

test('limpeza: pasta inexistente não é erro', async () => {
    assert.equal(
        await deleteOldArtFiles({ dir: join(tmpdir(), 'nao-existe-foco'), keep: new Set(), days: 30 }),
        0
    );
});
