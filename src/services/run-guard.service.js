import pool from '../config/database.js';
import { isBusinessDay } from '../utils/calendar.js';

// Nome da trava do MySQL que impede duas execuções simultâneas da rotina.
const LOCK_NAME = 'foco_nos_fiis_daily_run';

const MESSAGE_MAX_LENGTH = 500;

function truncateMessage(message) {
    if (!message) return null;

    const text = String(message);

    return text.length > MESSAGE_MAX_LENGTH
        ? `${text.slice(0, MESSAGE_MAX_LENGTH - 3)}...`
        : text;
}

// Tenta obter a trava sem esperar. Retorna null se outra execução já a tem.
//
// GET_LOCK pertence à conexão: ela fica reservada enquanto a rotina roda
// e, se o processo morrer, o MySQL libera a trava sozinho ao fechar a conexão.
export async function acquireRunLock() {
    const connection = await pool.getConnection();

    try {
        const [rows] = await connection.query(
            'SELECT GET_LOCK(?, 0) AS acquired',
            [LOCK_NAME]
        );

        if (rows[0].acquired !== 1) {
            connection.release();
            return null;
        }

        return {
            async release() {
                try {
                    await connection.query('SELECT RELEASE_LOCK(?)', [LOCK_NAME]);
                } finally {
                    connection.release();
                }
            }
        };

    } catch (error) {
        connection.release();
        throw error;
    }
}

// Com a trava em mãos, nenhuma outra execução está ativa. Logo, qualquer
// registro ainda em 'running' veio de um processo que morreu antes de
// chegar ao Instagram: é seguro marcá-lo como falha.
// Deve ser chamada somente depois de acquireRunLock().
export async function closeInterruptedRuns() {
    const [result] = await pool.execute(`
        UPDATE job_runs
        SET status = 'failed',
            finished_at = NOW(),
            message = 'Execução interrompida antes de publicar (processo encerrado sem finalizar).'
        WHERE status = 'running'
    `);

    return result.affectedRows;
}

// Regras determinísticas que decidem se a rotina pode seguir hoje.
export async function checkDailyEligibility(runDate) {
    if (!isBusinessDay(runDate)) {
        return {
            eligible: false,
            reason: 'Não é dia útil (fim de semana ou feriado da B3).'
        };
    }

    // Execução anterior que parou no meio do envio ao Instagram: não dá para
    // saber se o post saiu. Briefing: não repetir a publicação cegamente.
    const [pending] = await pool.execute(`
        SELECT id, run_date
        FROM job_runs
        WHERE status = 'publishing'
        ORDER BY id DESC
        LIMIT 1
    `);

    if (pending.length > 0) {
        return {
            eligible: false,
            reason:
                `A execução #${pending[0].id} parou durante a publicação. ` +
                'Confira o Instagram e altere o status desse registro em job_runs ' +
                "para 'published' ou 'failed' antes de liberar a rotina."
        };
    }

    const [published] = await pool.execute(`
        SELECT id
        FROM publications
        WHERE publication_date = ?
        LIMIT 1
    `, [runDate]);

    if (published.length > 0) {
        return {
            eligible: false,
            reason: `Já houve publicação em ${runDate} (publications #${published[0].id}).`
        };
    }

    return { eligible: true };
}

export async function startRun(runDate) {
    const [result] = await pool.execute(`
        INSERT INTO job_runs (run_date, status, started_at)
        VALUES (?, 'running', NOW())
    `, [runDate]);

    return result.insertId;
}

// Chamar imediatamente antes de enviar ao Instagram (fase de publicação).
export async function markRunPublishing(runId, newsId) {
    await pool.execute(`
        UPDATE job_runs
        SET status = 'publishing',
            news_id = ?
        WHERE id = ?
    `, [newsId, runId]);
}

export async function finishRun(runId, {
    status,
    message = null,
    newsId = null,
    aiModel = null
}) {
    await pool.execute(`
        UPDATE job_runs
        SET status = ?,
            message = ?,
            news_id = COALESCE(?, news_id),
            ai_model = COALESCE(?, ai_model),
            finished_at = NOW()
        WHERE id = ?
    `, [status, truncateMessage(message), newsId, aiModel, runId]);
}
