import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    publishImage,
    buildPublicImageUrl,
    isPublishEnabled,
    PublishOutcomeError
} from '../src/services/publication.service.js';

// API falsa: statuses = sequência devolvida por getContainerStatus.
function fakeApi({ statuses = ['FINISHED'], publish = () => 'MEDIA1', latest = 'MEDIA_LATEST', create } = {}) {
    const calls = [];
    let index = 0;

    return {
        calls,
        api: {
            async createImageContainer() {
                calls.push('create');
                if (create) return create();
                return 'C1';
            },
            async getContainerStatus() {
                calls.push('status');
                const value = statuses[Math.min(index, statuses.length - 1)];
                index++;
                if (value instanceof Error) throw value;
                return value;
            },
            async publishContainer() {
                calls.push('publish');
                return publish();
            },
            async getLatestMediaId() {
                calls.push('latest');
                return latest;
            }
        }
    };
}

function run(api, onBeforePublish = async () => {}) {
    return publishImage({
        token: 't',
        userId: 'u',
        imageUrl: 'https://exemplo.com/arts/a.jpg',
        caption: 'legenda',
        onBeforePublish,
        api,
        pollDelayMs: 0
    });
}

test('publica: espera o contêiner, marca antes e publica', async () => {
    const { api, calls } = fakeApi({ statuses: ['IN_PROGRESS', 'FINISHED'] });
    const marks = [];

    const result = await run(api, async () => marks.push(calls.length));

    assert.deepEqual(result, { mediaId: 'MEDIA1', containerId: 'C1', recovered: false });
    assert.deepEqual(calls, ['create', 'status', 'status', 'publish']);
    // Marca "publishing" depois do contêiner pronto e antes de publicar.
    assert.deepEqual(marks, [3]);
});

test('erro antes de publicar = não publicado, sem marcar publishing', async () => {
    const { api } = fakeApi({ create: () => { throw new Error('image_url inválida'); } });
    let marked = false;

    await assert.rejects(run(api, async () => { marked = true; }), error =>
        error instanceof PublishOutcomeError && error.outcome === 'not_published');

    assert.equal(marked, false);
});

test('contêiner com erro de processamento = não publicado', async () => {
    const { api } = fakeApi({ statuses: ['ERROR'] });

    await assert.rejects(run(api), error =>
        error instanceof PublishOutcomeError && error.outcome === 'not_published');
});

test('erro ao publicar, mas o contêiner consta como publicado = sucesso', async () => {
    const { api } = fakeApi({
        statuses: ['FINISHED', 'PUBLISHED'],
        publish: () => { throw new Error('timeout'); }
    });

    const result = await run(api);

    assert.deepEqual(result, { mediaId: 'MEDIA_LATEST', containerId: 'C1', recovered: true });
});

test('erro ao publicar com contêiner ainda pronto = não publicado', async () => {
    const { api } = fakeApi({
        statuses: ['FINISHED', 'FINISHED'],
        publish: () => { throw new Error('limite de publicações'); }
    });

    await assert.rejects(run(api), error =>
        error instanceof PublishOutcomeError && error.outcome === 'not_published');
});

test('erro ao publicar sem conseguir confirmar = resultado desconhecido', async () => {
    const { api } = fakeApi({
        statuses: ['FINISHED', new Error('rede fora')],
        publish: () => { throw new Error('timeout'); }
    });

    await assert.rejects(run(api), error =>
        error instanceof PublishOutcomeError && error.outcome === 'unknown');
});

test('endereço público da arte', () => {
    assert.equal(
        buildPublicImageUrl('C:\\projeto\\storage\\arts\\2026-12-01-HGRE11.jpg', 'https://site.com.br/'),
        'https://site.com.br/arts/2026-12-01-HGRE11.jpg'
    );
    assert.throws(() => buildPublicImageUrl('a.jpg', 'http://site.com.br'), /https/);
    assert.throws(() => buildPublicImageUrl('a.jpg', ''), /https/);
});

test('interruptor de publicação só liga com "true"', () => {
    const original = process.env.INSTAGRAM_PUBLISH_ENABLED;

    try {
        for (const [value, expected] of [['true', true], ['TRUE', true], ['false', false], ['1', false], [undefined, false]]) {
            if (value === undefined) delete process.env.INSTAGRAM_PUBLISH_ENABLED;
            else process.env.INSTAGRAM_PUBLISH_ENABLED = value;

            assert.equal(isPublishEnabled(), expected, String(value));
        }
    } finally {
        if (original === undefined) delete process.env.INSTAGRAM_PUBLISH_ENABLED;
        else process.env.INSTAGRAM_PUBLISH_ENABLED = original;
    }
});

test('tipo da chave pelo prefixo', async () => {
    const { getTokenFlavor } = await import('../src/services/instagram.service.js');

    assert.equal(getTokenFlavor('IGAAabc'), 'instagram');
    assert.equal(getTokenFlavor('EAAGabc'), 'facebook');
});

test('validade da chave EAA: menor prazo entre chave e acesso aos dados', async () => {
    const { computeTokenExpiry } = await import('../src/services/instagram.service.js');

    assert.equal(computeTokenExpiry({ expires_at: 0, data_access_expires_at: 0 }), null);
    assert.equal(
        computeTokenExpiry({ expires_at: 0, data_access_expires_at: 1800000000 }).toISOString(),
        new Date(1800000000 * 1000).toISOString()
    );
    assert.equal(
        computeTokenExpiry({ expires_at: 1790000000, data_access_expires_at: 1800000000 }).toISOString(),
        new Date(1790000000 * 1000).toISOString()
    );
});
