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
import { getSaoPauloDate, getSaoPauloDateTime } from '../src/utils/calendar.js';

import {
    acquireRunLock,
    closeInterruptedRuns,
    checkDailyEligibility,
    startRun,
    finishRun
} from '../src/services/run-guard.service.js';

import { getIfixUniverse } from '../src/services/ifix.service.js';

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

        // Próximas fases: coleta → seleção por IA → validação → arte →
        // publicação → registro.
        const message = 'Etapas de coleta, seleção e publicação ainda não implementadas.';

        await finishRun(runId, { status: 'skipped', message });
        log(message);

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
