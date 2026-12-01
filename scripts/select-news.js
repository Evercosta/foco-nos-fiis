// Teste da seleção editorial SEM gravar nada no banco (não marca notícias,
// não registra execução). Usa as notícias já coletadas e chama a IA.
//
//   npm run select

import 'dotenv/config';

import pool from '../src/config/database.js';
import { getSaoPauloDate } from '../src/utils/calendar.js';
import { getIfixUniverse } from '../src/services/ifix.service.js';
import { runEditorialSelection } from '../src/services/editorial-selection.service.js';
import { renderArt, getArtPath } from '../src/services/art.service.js';

try {
    const universe = await getIfixUniverse();

    const result = await runEditorialSelection({
        runDate: getSaoPauloDate(),
        universe: universe.tickers,
        dryRun: true
    });

    console.log('--- Etapas');
    for (const line of result.log) console.log(line);
    console.log(`Chamadas à IA: ${result.aiCalls} (${result.aiModel})`);

    if (!result.selected) {
        console.log(`\nNada selecionado: ${result.reason}`);
    } else {
        const c = result.content;

        console.log(`\n--- Selecionada: #${c.newsId} ${c.ticker} (${c.source})`);
        console.log(c.sourceUrl);
        console.log(`\nJustificativa: ${c.justification}`);
        if (c.repeatJustification) console.log(`Repetição de fundo: ${c.repeatJustification}`);

        console.log('\nFatos e evidências:');
        c.facts.forEach((f, i) => console.log(`${i + 1}. ${f.fact}\n   "${f.evidence}"`));

        console.log(`\n--- Manchete\n${c.headline}`);
        console.log(`\n--- Legenda\n${c.caption}`);

        const imagePath = await renderArt({
            ticker: c.ticker,
            headline: c.headline,
            outputPath: getArtPath(getSaoPauloDate(), c.ticker, 'teste-')
        });

        console.log(`\n--- Arte de teste\n${imagePath}`);
    }

} catch (error) {
    console.error(error);
    process.exitCode = 1;

} finally {
    await pool.end();
}
