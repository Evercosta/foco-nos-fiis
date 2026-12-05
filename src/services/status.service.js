// Situação geral do sistema: alimenta o painel /admin/status, o comando
// `npm run status` e os alertas da rotina diária (monitor.service.js).
// Só lê o banco; não altera nada.

import pool from '../config/database.js';
import { getSaoPauloDate, countBusinessDaysAfter } from '../utils/calendar.js';
import { IFIX_MAX_AGE_DAYS } from './ifix.service.js';
import { getTokenInfo } from './instagram-auth.service.js';
import { isPublishEnabled } from './publication.service.js';
import { isHealthcheckConfigured } from './monitor.service.js';

// Alertar a partir de N dias úteis seguidos sem publicar.
export const ALERT_BUSINESS_DAYS_WITHOUT_PUBLICATION = 3;

// Alertar quando a chave do Instagram expirar em menos de N dias.
export const ALERT_TOKEN_DAYS_LEFT = 10;

// A lista do IFIX é renovada a cada IFIX_MAX_AGE_DAYS; se passar disto,
// a renovação está falhando há duas semanas.
export const ALERT_IFIX_AGE_DAYS = IFIX_MAX_AGE_DAYS + 14;

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(from, to) {
    return Math.floor((to.getTime() - from.getTime()) / DAY_MS);
}

// Lista de pontos que pedem atenção, em português, a partir do retrato do
// sistema. Lista vazia = tudo certo.
export function buildAttention({
    pendingRun = null,
    lastRun = null,
    lastPublicationDate = null,
    lastRunDate = null,
    token = null,
    ifixUpdatedAt = null,
    now = new Date()
}) {
    const items = [];

    if (pendingRun) {
        items.push(
            `Execução #${pendingRun.id} (${pendingRun.run_date}) travada em 'publishing': ` +
            'confira no Instagram se o post saiu e libere a rotina (README, "Execução travada").'
        );
    }

    if (lastRun?.status === 'failed') {
        items.push(`A última execução (#${lastRun.id}, ${lastRun.run_date}) falhou: ${lastRun.message ?? 'sem mensagem'}`);
    }

    if (lastPublicationDate && lastRunDate) {
        const days = countBusinessDaysAfter(lastPublicationDate, lastRunDate);

        if (days >= ALERT_BUSINESS_DAYS_WITHOUT_PUBLICATION) {
            items.push(
                `${days} dias úteis seguidos sem publicar (última publicação em ${lastPublicationDate}).`
            );
        }
    }

    if (token?.expiresAt && !token.neverExpires) {
        const daysLeft = daysBetween(now, token.expiresAt);

        if (daysLeft < 0) {
            items.push('A chave do Instagram expirou: gere uma nova no painel da Meta.');
        } else if (daysLeft < ALERT_TOKEN_DAYS_LEFT) {
            items.push(`A chave do Instagram expira em ${daysLeft} dia(s): gere uma nova no painel da Meta.`);
        }
    }

    if (ifixUpdatedAt && daysBetween(ifixUpdatedAt, now) > ALERT_IFIX_AGE_DAYS) {
        items.push(
            `A lista do IFIX não é atualizada há ${daysBetween(ifixUpdatedAt, now)} dias ` +
            '(a B3 pode ter mudado o endereço da carteira).'
        );
    }

    return items;
}

async function firstRow(sql, params = []) {
    const [rows] = await pool.execute(sql, params);
    return rows[0] ?? null;
}

// includeLastRunFailure: false quando quem chama já relata a própria falha
// (rotina diária), para não repetir a mensagem no alerta.
export async function getSystemStatus({ recent = 10, includeLastRunFailure = true } = {}) {
    const [[db]] = await pool.query('SELECT DATABASE() AS name, NOW() AS server_time');

    const [runs] = await pool.query(`
        SELECT id, run_date, status, message, news_id, ai_model, started_at, finished_at
        FROM job_runs
        ORDER BY id DESC
        LIMIT ?
    `, [recent]);

    const [publications] = await pool.query(`
        SELECT id, publication_date, published_at, ticker, headline, instagram_media_id
        FROM publications
        ORDER BY published_at DESC
        LIMIT ?
    `, [recent]);

    const pendingRun = await firstRow(`
        SELECT id, run_date, message
        FROM job_runs
        WHERE status = 'publishing'
        ORDER BY id DESC
        LIMIT 1
    `);

    const lastFinished = await firstRow(`
        SELECT MAX(run_date) AS run_date
        FROM job_runs
        WHERE finished_at IS NOT NULL
    `);

    const ifix = await firstRow(`
        SELECT COUNT(*) AS total, MAX(reference_date) AS reference_date, MAX(updated_at) AS updated_at
        FROM ifix_composition
    `);

    const [newsByStatus] = await pool.query(
        'SELECT status, COUNT(*) AS total FROM news GROUP BY status ORDER BY status'
    );

    const totals = await firstRow(`
        SELECT
            (SELECT COUNT(*) FROM publications) AS publications,
            (SELECT COUNT(*) FROM job_runs) AS job_runs,
            (SELECT COUNT(*) FROM news) AS news
    `);

    const token = await getTokenInfo();

    const lastPublicationDate = publications[0]?.publication_date ?? null;
    const lastRunDate = lastFinished?.run_date ?? null;

    return {
        checkedAt: getSaoPauloDate(),
        database: { online: true, name: db.name, serverTime: db.server_time },
        attention: buildAttention({
            pendingRun,
            lastRun: includeLastRunFailure ? (runs.find(run => run.finished_at) ?? null) : null,
            lastPublicationDate,
            lastRunDate,
            token,
            ifixUpdatedAt: ifix?.updated_at ?? null
        }),
        businessDaysWithoutPublication: lastPublicationDate && lastRunDate
            ? countBusinessDaysAfter(lastPublicationDate, lastRunDate)
            : null,
        instagram: {
            publishEnabled: isPublishEnabled(),
            token: token && {
                flavor: token.flavor,
                expiresAt: token.neverExpires ? null : token.expiresAt,
                neverExpires: token.neverExpires
            }
        },
        monitoring: { healthcheckConfigured: isHealthcheckConfigured() },
        ifix: {
            funds: ifix?.total ?? 0,
            referenceDate: ifix?.reference_date ?? null,
            updatedAt: ifix?.updated_at ?? null
        },
        totals: {
            ...totals,
            newsByStatus: Object.fromEntries(newsByStatus.map(row => [row.status, row.total]))
        },
        recentRuns: runs,
        recentPublications: publications
    };
}
