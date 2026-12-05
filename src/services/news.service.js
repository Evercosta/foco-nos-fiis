import pool from '../config/database.js';
import { createHash } from 'node:crypto';

function generateHash(value) {
    return createHash('sha256')
        .update(value)
        .digest('hex');
}

function normalizeTitle(title) {
    return title
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .trim()
        .replace(/\s+/g, ' ');
}

// Remove o sufixo " - Nome do Portal" que o Google News acrescenta ao título.
// Sem ele, a mesma matéria tem o mesmo título em qualquer busca.
export function cleanFeedTitle(title, source) {
    const trimmed = String(title ?? '').trim().replace(/\s+/g, ' ');

    if (source) {
        const suffix = ` - ${String(source).trim()}`;

        if (trimmed.endsWith(suffix)) {
            return trimmed.slice(0, -suffix.length).trim();
        }
    }

    return trimmed;
}

// Hash do título normalizado, sem o ticker: a mesma matéria encontrada nas
// buscas de fundos diferentes vira um único registro.
export function buildContentHash(title) {
    return generateHash(normalizeTitle(title));
}

function normalizeUrl(url) {
    const normalizedUrl = new URL(url);

    normalizedUrl.hash = '';

    for (const param of [...normalizedUrl.searchParams.keys()]) {
        if (
            param.startsWith('utm_') ||
            ['fbclid', 'gclid', 'mc_cid', 'mc_eid', 'igshid'].includes(param)
        ) {
            normalizedUrl.searchParams.delete(param);
        }
    }

    return normalizedUrl.toString();
}

// Consulta barata feita antes de resolver o link do Google News.
export async function newsExistsByTitle(title) {
    const [rows] = await pool.execute(
        'SELECT id FROM news WHERE content_hash = ? LIMIT 1',
        [buildContentHash(title)]
    );

    return rows.length > 0;
}

export async function createNews(data) {
    const {
        ticker,
        title,
        source,
        source_url,
        published_at = null
    } = data;

    const sourceUrlHash = generateHash(normalizeUrl(source_url));
    const contentHash = buildContentHash(title);

    const sql = `
        INSERT INTO news (
            ticker,
            title,
            source,
            source_url,
            source_url_hash,
            content_hash,
            published_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    const [result] = await pool.execute(sql, [
        ticker.toUpperCase(),
        title,
        source,
        source_url,
        sourceUrlHash,
        contentHash,
        published_at
    ]);

    return {
        id: result.insertId,
        ticker: ticker.toUpperCase(),
        title,
        status: 'found'
    };
}
