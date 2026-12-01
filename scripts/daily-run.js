// Rotina diária do Foco nos FIIs — chamada pelo Cron Job da Hostinger
// em dias úteis, por volta das 19h (America/Sao_Paulo):
//
//   node scripts/daily-run.js
//
// Roda uma vez e encerra (sem processo permanente nem setInterval).
// Código de saída: 0 = concluído (publicou, nada a publicar ou pulou),
//                  1 = falha (registrada em job_runs).

// Carrega o .env antes de qualquer outro módulo ler process.env.
import 'dotenv/config';

import pool from '../src/config/database.js';
import {
    getSaoPauloDate,
    getSaoPauloDateTime,
    getBusinessDaysWindowStart
} from '../src/utils/calendar.js';

import {
    acquireRunLock,
    closeInterruptedRuns,
    checkDailyEligibility,
    startRun,
    finishRun
} from '../src/services/run-guard.service.js';

import { getIfixUniverse } from '../src/services/ifix.service.js';
import { collectUniverseNews } from '../src/services/rss.service.js';
import { runEditorialSelection } from '../src/services/editorial-selection.service.js';
import { renderArt, getArtPath } from '../src/services/art.service.js';
import { MAX_LOOKBACK_BUSINESS_DAYS } from '../src/config/editorial-rules.js';

function log(message) {
    console.log(`[${getSaoPauloDateTime()}] ${message}`);
}

async function main() {
    const runDate = getSaoPauloDate();

    const lock = await acquireRunLock();

    if (!lock) {
        log('Outra execução já está em andamento. Encerrando sem fazer nada.');
        return 0;
    }

    let runId = null;

    try {
        const interrupted = await closeInterruptedRuns();

        if (interrupted > 0) {
            log(`${interrupted} execução(ões) interrompida(s) marcada(s) como falha.`);
        }

        runId = await startRun(runDate);
        log(`Execução #${runId} iniciada para ${runDate}.`);

        const eligibility = await checkDailyEligibility(runDate);

        if (!eligibility.eligible) {
            await finishRun(runId, { status: 'skipped', message: eligibility.reason });
            log(`Pulada: ${eligibility.reason}`);
            return 0;
        }

        // Universo editorial: 50 maiores do IFIX (atualizado ~1x por mês).
        const universe = await getIfixUniverse();

        if (universe.warning) {
            log(`Aviso: ${universe.warning}`);
        }

        log(
            `Universo IFIX: ${universe.tickers.size} fundos ` +
            `(carteira de ${universe.referenceDate}` +
            `${universe.refreshed ? ', atualizada agora da B3' : ''}).`
        );

        // Coleta das notícias da janela máxima (5 dias úteis).
        const since = getBusinessDaysWindowStart(MAX_LOOKBACK_BUSINESS_DAYS, runDate);

        log(`Coletando notícias desde ${since}...`);

        const collection = await collectUniverseNews(universe.tickers, { since });

        log(
            `Coleta: ${collection.inserted} nova(s), ${collection.duplicated} já cadastrada(s), ` +
            `${collection.notAboutTicker} fora do tema, ${collection.outOfWindow} fora da janela, ` +
            `${collection.errors} erro(s) em ${collection.found} itens de ${collection.tickers} feeds.`
        );

        if (collection.failedTickers.length > 0) {
            log(`Feeds com falha: ${collection.failedTickers.join(', ')}.`);
        }

        if (collection.tickers === 0) {
            throw new Error('Nenhum feed de notícias pôde ser consultado.');
        }

        // Seleção por IA + validação no backend.
        const selection = await runEditorialSelection({
            runDate,
            universe: universe.tickers
        });

        for (const line of selection.log) {
            log(line);
        }

        log(`Chamadas à IA: ${selection.aiCalls} (${selection.aiModel}).`);

        if (!selection.selected) {
            // Briefing: sem notícia elegível, encerrar sem publicar.
            await finishRun(runId, {
                status: 'no_news',
                message: selection.reason,
                aiModel: selection.aiModel
            });

            log(`Nada a publicar hoje: ${selection.reason}`);
            return 0;
        }

        const { content } = selection;

        log(`Manchete: ${content.headline}`);
        log(`Legenda:\n${content.caption}`);

        // Arte 1080x1080.
        const imagePath = await renderArt({
            ticker: content.ticker,
            headline: content.headline,
            outputPath: getArtPath(runDate, content.ticker)
        });

        log(`Arte gerada: ${imagePath}`);

        // Próxima fase: publicação no Instagram (6).
        const message =
            `Selecionada #${content.newsId} ${content.ticker}; arte gerada; ` +
            'publicação ainda não implementada. ' +
            `Motivo: ${content.justification}`;

        await finishRun(runId, {
            status: 'skipped',
            message,
            newsId: content.newsId,
            aiModel: selection.aiModel
        });

        return 0;

    } catch (error) {
        console.error(error);

        if (runId) {
            await finishRun(runId, { status: 'failed', message: error.message })
                .catch(finishError => console.error('Falha ao registrar erro:', finishError));
        }

        log(`Falha: ${error.message}`);

        return 1;

    } finally {
        await lock.release().catch(error => console.error('Falha ao liberar trava:', error));
    }
}

try {
    process.exitCode = await main();
} catch (error) {
    // Erro antes de obter a trava (ex.: banco fora do ar).
    console.error(error);
    process.exitCode = 1;
} finally {
    await pool.end();
}
