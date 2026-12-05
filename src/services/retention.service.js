// Política de retenção (briefing, seção 6): guardar só o necessário.
// Publicações e suas notícias/artes ficam para sempre; o resto é apagado
// depois do prazo.

import { readdir, stat, unlink } from 'node:fs/promises';
import { basename, join } from 'node:path';

import pool from '../config/database.js';
import { ARTS_DIR } from './art.service.js';

// Notícias coletadas e nunca publicadas, e artes não publicadas.
export const RETENTION_DAYS = 30;

// Histórico de execuções (job_runs).
export const RUN_RETENTION_DAYS = 365;

// Notícias nunca publicadas, mais antigas que o prazo. Preserva as que
// estão ligadas a uma execução travada em 'publishing' (conferência manual).
// (A coleta só considera os últimos 7 dias, então não voltam a entrar.)
async function deleteOldNews(days) {
    const [result] = await pool.execute(`
        DELETE n
        FROM news n
        LEFT JOIN publications p ON p.news_id = n.id
        WHERE p.id IS NULL
          AND n.status <> 'published'
          AND COALESCE(n.published_at, n.created_at) < DATE_SUB(NOW(), INTERVAL ? DAY)
          AND NOT EXISTS (
              SELECT 1 FROM job_runs j
              WHERE j.news_id = n.id AND j.status = 'publishing'
          )
    `, [days]);

    return result.affectedRows;
}

// Execuções antigas. Nunca apaga as que estão em andamento ou travadas
// em 'publishing', que aguardam conferência manual.
async function deleteOldRuns(days) {
    const [result] = await pool.execute(`
        DELETE FROM job_runs
        WHERE run_date < DATE_SUB(CURDATE(), INTERVAL ? DAY)
          AND status NOT IN ('running', 'publishing')
    `, [days]);

    return result.affectedRows;
}

// Apaga artes .jpg mais antigas que o prazo, exceto as publicadas (keep).
export async function deleteOldArtFiles({ dir, keep, days, now = Date.now() }) {
    let files;

    try {
        files = await readdir(dir);
    } catch (error) {
        if (error.code === 'ENOENT') return 0;
        throw error;
    }

    const limit = now - days * 24 * 60 * 60 * 1000;
    let deleted = 0;

    for (const file of files) {
        if (!file.toLowerCase().endsWith('.jpg') || keep.has(file)) continue;

        const path = join(dir, file);
        const info = await stat(path);

        if (info.isFile() && info.mtimeMs < limit) {
            await unlink(path);
            deleted++;
        }
    }

    return deleted;
}

export async function runRetention({
    days = RETENTION_DAYS,
    runDays = RUN_RETENTION_DAYS
} = {}) {
    const news = await deleteOldNews(days);
    const runs = await deleteOldRuns(runDays);

    const [rows] = await pool.execute(
        'SELECT image_path FROM publications WHERE image_path IS NOT NULL'
    );

    const keep = new Set(rows.map(row => basename(row.image_path)));
    const arts = await deleteOldArtFiles({ dir: ARTS_DIR, keep, days });

    return { news, runs, arts };
}
