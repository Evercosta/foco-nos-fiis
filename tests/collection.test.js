import { test } from 'node:test';
import assert from 'node:assert/strict';

import { isTitleAboutTicker } from '../src/services/rss.service.js';
import { cleanFeedTitle, buildContentHash } from '../src/services/news.service.js';

// Títulos reais do Google News (dez/2026).
test('aceita notícia sobre o fundo', () => {
    assert.equal(isTitleAboutTicker('HGLG11 compra participação em galpão logístico em Itupeva', 'HGLG11'), true);
    assert.equal(isTitleAboutTicker('FII HGLG11 divulga novos dividendos para dezembro; confira valor e yield', 'HGLG11'), true);
    assert.equal(isTitleAboutTicker('MCRE11 abre consulta para autorizar recompra de cotas', 'MCRE11'), true);
});

test('aceita título com até dois fundos', () => {
    assert.equal(isTitleAboutTicker('GGRC11 ou HGLG11: diferenças entre os FIIs de logística', 'HGLG11'), true);
});

test('recusa título sem o ticker', () => {
    assert.equal(isTitleAboutTicker('Fiagro ou FII de papel: quanto R$ 10 mil renderam em 1 ano?', 'KNCR11'), false);
    assert.equal(isTitleAboutTicker('TRXF11 foi o FII mais negociado na B3 em outubro', 'KNCR11'), false);
});

test('recusa resumo com vários fundos', () => {
    assert.equal(isTitleAboutTicker('MXRF11, VISC11, HGLG11, HGRU11: FIIs divulgam dividendos nesta segunda (30); confira', 'HGLG11'), false);
});

test('remove o sufixo do portal adicionado pelo Google News', () => {
    assert.equal(
        cleanFeedTitle('MCRE11 abre consulta para autorizar recompra de cotas - Fiis', 'Fiis'),
        'MCRE11 abre consulta para autorizar recompra de cotas'
    );
    assert.equal(
        cleanFeedTitle('GGRC11 ou HGLG11 - Suno - Investimentos Inteligentes', 'Suno - Investimentos Inteligentes'),
        'GGRC11 ou HGLG11'
    );
    // Hífen que faz parte do título é preservado.
    assert.equal(cleanFeedTitle('FII X - novo recorde', 'InfoMoney'), 'FII X - novo recorde');
});

test('mesma matéria em portais diferentes gera o mesmo hash', () => {
    const a = cleanFeedTitle('HGLG11 compra galpão em Itupeva - Fiis', 'Fiis');
    const b = cleanFeedTitle('HGLG11 compra galpão  em Itupeva - Clube FII News', 'Clube FII News');

    assert.equal(buildContentHash(a), buildContentHash(b));
});
