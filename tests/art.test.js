import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

import { buildHeadlineMarkup, renderArt } from '../src/services/art.service.js';
import { COLORS } from '../src/config/art-style.js';

function highlighted(headline) {
    const markup = buildHeadlineMarkup(headline);
    const pattern = new RegExp(`<span foreground="${COLORS.yellow}">([^<]*)</span>`, 'g');

    return [...markup.matchAll(pattern)].map(m => m[1]);
}

test('destaca em amarelo valores, percentuais e números com unidade', () => {
    assert.deepEqual(
        highlighted('Resultado sobe 22,3% em outubro e dividendo de R$ 1,17 por cota é mantido'),
        ['22,3%', 'R$ 1,17']
    );
    assert.deepEqual(
        highlighted('Fundo adquire imóveis por R$ 205,4 milhões e 53,1% de prédio'),
        ['R$ 205,4 milhões', '53,1%']
    );
});

test('anos e inteiros soltos ficam em branco', () => {
    assert.deepEqual(highlighted('Fundo aprova 6ª emissão em dezembro de 2026'), []);
});

test('escapa caracteres especiais da marcação', () => {
    assert.ok(buildHeadlineMarkup('Lucro & receita <alta>').includes('Lucro &amp; receita &lt;alta&gt;'));
});

test('gera JPEG 1080x1080', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'foco-art-'));

    try {
        const outputPath = await renderArt({
            ticker: 'HGLG11',
            headline: 'Resultado sobe 22,3% em outubro e dividendo de R$ 1,17 por cota é mantido',
            outputPath: join(dir, 'arte.jpg')
        });

        const meta = await sharp(outputPath).metadata();

        assert.equal(meta.format, 'jpeg');
        assert.equal(meta.width, 1080);
        assert.equal(meta.height, 1080);

    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

test('manchete longa demais é recusada', async () => {
    await assert.rejects(
        renderArt({
            ticker: 'HGLG11',
            headline: 'palavra '.repeat(80),
            outputPath: join(tmpdir(), 'nao-deve-existir.jpg')
        }),
        /longa demais/
    );
});
