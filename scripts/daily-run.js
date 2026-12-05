// Rotina diária do Foco nos FIIs — chamada pelo Cron Job da Hostinger
// em dias úteis, por volta das 19h (America/Sao_Paulo):
//
//   node scripts/daily-run.js
//
// Roda uma vez e encerra (sem processo permanente nem setInterval).
// Código de saída: 0 = concluído (publicou, nada a publicar ou pulou),
//                  1 = falha (registrada em job_runs).
//
// Com HEALTHCHECK_URL configurado, avisa o monitoramento no início e no fim
// (ver src/services/monitor.service.js).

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
    markRunPublishing,
    finishRun
} from '../src/services/run-guard.service.js';

import { getIfixUniverse } from '../src/services/ifix.service.js';
import { runRetention } from '../src/services/retention.service.js';
import { collectUniverseNews } from '../src/services/rss.service.js';
import { runEditorialSelection } from '../src/services/editorial-selection.service.js';
import { renderArt, getArtPath } from '../src/services/art.service.js';
import { getInstagramToken } from '../src/services/instagram-auth.service.js';
import { getAccount } from '../src/services/instagram.service.js';

import {
    isPublishEnabled,
    buildPublicImageUrl,
    assertPublicImage,
    publishImage,
    recordPublication,
    releaseSelectedNews,
    PublishOutcomeError
} from '../src/services/publication.service.js';
import { MAX_LOOKBACK_BUSINESS_DAYS } from '../src/config/editorial-rules.js';
import { createMonitor, buildReport } from '../src/services/monitor.service.js';
import { getSystemStatus } from '../src/services/status.service.js';

function log(message) {
    console.log(`[${getSaoPauloDateTime()}] ${message}`);
}

// Desfecho da execução: código de saída, status e motivo.
function outcome(code, status, message = null) {
    return { code, status, message };
}

async function main(runDate, monitor) {
    const lock = await acquireRunLock();

    if (!lock) {
        log('Outra execução já está em andamento. Encerrando sem fazer nada.');
        return outcome(0, 'locked');
    }

    await monitor.start();

    let runId = null;

    try {
        const interrupted = await closeInterruptedRuns();

        if (interrupted > 0) {
            log(`${interrupted} execução(ões) interrompida(s) marcada(s) como falha.`);
        }

        // Limpeza do que passou do prazo de retenção (não impede a rotina).
        try {
            const removed = await runRetention();

            if (removed.news > 0 || removed.runs > 0 || removed.arts > 0) {
                log(
                    `Limpeza: ${removed.news} notícia(s), ${removed.runs} execução(ões) ` +
                    `e ${removed.arts} arte(s) antigas removidas.`
                );
            }
        } catch (error) {
            log(`Aviso: falha na limpeza de dados antigos (${error.message}).`);
        }

        runId = await startRun(runDate);
        log(`Execução #${runId} iniciada para ${runDate}.`);

        const eligibility = await checkDailyEligibility(runDate);

        if (!eligibility.eligible) {
            await finishRun(runId, { status: 'skipped', message: eligibility.reason });
            log(`Pulada: ${eligibility.reason}`);
            return outcome(0, 'skipped', eligibility.reason);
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
            return outcome(0, 'no_news', selection.reason);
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

        const runInfo = { newsId: content.newsId, aiModel: selection.aiModel };

        // Interruptor de segurança desligado: tudo pronto, mas só simula.
        if (!isPublishEnabled()) {
            const message =
                `Simulação (INSTAGRAM_PUBLISH_ENABLED desligado): publicaria #${content.newsId} ` +
                `${content.ticker}. Motivo: ${content.justification}`;

            await finishRun(runId, { status: 'skipped', message, ...runInfo });
            log('Simulação: publicação no Instagram desligada (INSTAGRAM_PUBLISH_ENABLED).');
            return outcome(0, 'skipped', message);
        }

        // Publicação real -------------------------------------------------------
        let published;

        try {
            const imageUrl = buildPublicImageUrl(imagePath);
            await assertPublicImage(imageUrl);

            const token = await getInstagramToken();
            const account = await getAccount(token);

            log(`Publicando em @${account.username}: ${imageUrl}`);

            published = await publishImage({
                token,
                userId: account.userId,
                imageUrl,
                caption: content.caption,
                onBeforePublish: () => markRunPublishing(runId, content.newsId)
            });

        } catch (error) {
            if (error instanceof PublishOutcomeError && error.outcome === 'unknown') {
                // Pode ter saído: fica em 'publishing' e trava as próximas
                // execuções até conferência manual (briefing: não repetir cegamente).
                await finishRun(runId, {
                    status: 'publishing',
                    message: `${error.message} Confira o Instagram antes de liberar a rotina.`,
                    ...runInfo
                });

                log(`ATENÇÃO: resultado da publicação desconhecido. ${error.message}`);
                return outcome(1, 'publishing', `Resultado da publicação desconhecido: ${error.message}`);
            }

            // Com certeza não publicou: a notícia volta a concorrer amanhã e a
            // execução é registrada como falha no bloco catch principal.
            await releaseSelectedNews(content.newsId)
                .catch(releaseError => console.error('Falha ao liberar a notícia:', releaseError));

            throw error;
        }

        log(
            `Publicado no Instagram (mídia ${published.mediaId ?? 'desconhecida'}` +
            `${published.recovered ? ', confirmado após erro' : ''}).`
        );

        try {
            const publicationId = await recordPublication({
                content,
                imagePath,
                mediaId: published.mediaId
            });

            await finishRun(runId, {
                status: 'published',
                message: `Publicado ${content.ticker} (publications #${publicationId}, mídia ${published.mediaId ?? '?'}).`,
                ...runInfo
            });

            log(`Registrado em publications #${publicationId}.`);
            return outcome(0, 'published', `${content.ticker}: ${content.headline}`);

        } catch (error) {
            // Saiu no Instagram, mas não ficou registrado: trava a rotina para
            // não publicar de novo hoje.
            await finishRun(runId, {
                status: 'publishing',
                message:
                    `Publicado no Instagram (mídia ${published.mediaId ?? '?'}), mas falhou ao ` +
                    `registrar em publications: ${error.message}. Registre manualmente.`,
                ...runInfo
            });

            log(`ATENÇÃO: publicado, mas não registrado no banco. ${error.message}`);
            return outcome(1, 'publishing', `Publicado, mas não registrado no banco: ${error.message}`);
        }

    } catch (error) {
        console.error(error);

        if (runId) {
            await finishRun(runId, { status: 'failed', message: error.message })
                .catch(finishError => console.error('Falha ao registrar erro:', finishError));
        }

        log(`Falha: ${error.message}`);

        return outcome(1, 'failed', error.message);

    } finally {
        await lock.release().catch(error => console.error('Falha ao liberar trava:', error));
    }
}

// Pontos de atenção (execução travada, dias sem publicar, chave perto de
// expirar...) e aviso final ao monitoramento.
async function report(runDate, result, monitor) {
    let attention;

    try {
        // A falha desta execução já vai na mensagem; não repete.
        ({ attention } = await getSystemStatus({ recent: 1, includeLastRunFailure: false }));
    } catch (error) {
        attention = [`Não foi possível verificar a situação do sistema (${error.message}).`];
    }

    for (const item of attention) {
        log(`Atenção: ${item}`);
    }

    const body = buildReport({ runDate, ...result, attention });

    if (result.code !== 0 || attention.length > 0) {
        await monitor.fail(body);
    } else {
        await monitor.success(body);
    }
}

const runDate = getSaoPauloDate();
const monitor = createMonitor();

try {
    let result;

    try {
        result = await main(runDate, monitor);
    } catch (error) {
        // Erro antes de obter a trava (ex.: banco fora do ar).
        console.error(error);
        result = outcome(1, 'failed', `Erro antes de iniciar a rotina: ${error.message}`);
    }

    // Outra execução em andamento: ela mesma avisa ao terminar.
    if (result.status !== 'locked') {
        await report(runDate, result, monitor);
    }

    process.exitCode = result.code;

} finally {
    await pool.end();
}
