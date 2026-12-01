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

export async function checkDuplicateNews(data) {
    const { title, source_url } = data;

    const sourceUrlHash = generateHash(normalizeUrl(source_url));
    const contentHash = buildContentHash(title);

    const sql = `
        SELECT
            id,
            ticker,
            title,
            source,
            source_url,
            status,
            created_at
        FROM news
        WHERE source_url_hash = ?
           OR content_hash = ?
        LIMIT 5
    `;

    const [rows] = await pool.execute(sql, [
        sourceUrlHash,
        contentHash
    ]);

    return {
        duplicate: rows.length > 0,
        matches: rows
    };
}

export async function updateDuplicateNewsSource(data) {
    const {
        ticker,
        title,
        source,
        source_url,
        google_news_url = null
    } = data;

    if (!ticker || !title || !source || !source_url) {
        return {
            affectedRows: 0,
            updatedUrl: false,
            reason: 'Dados obrigatórios ausentes.'
        };
    }

    const contentHash = buildContentHash(title);

    const sourceUrlHash = generateHash(
        normalizeUrl(source_url)
    );

    const googleNewsUrlHash = google_news_url
        ? generateHash(normalizeUrl(google_news_url))
        : null;

    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        // Localiza a notícia pelo conteúdo ou pelas URLs.
        const [matches] = await connection.execute(`
            SELECT id
            FROM news
            WHERE content_hash = ?
               OR source_url_hash = ?
               OR (? IS NOT NULL AND source_url_hash = ?)
            ORDER BY CASE
                WHEN content_hash = ? THEN 0
                WHEN source_url_hash = ? THEN 1
                ELSE 2
            END
            LIMIT 1
            FOR UPDATE
        `, [
            contentHash,
            sourceUrlHash,
            googleNewsUrlHash,
            googleNewsUrlHash,
            contentHash,
            sourceUrlHash
        ]);

        if (matches.length === 0) {
            await connection.commit();

            return {
                affectedRows: 0,
                updatedUrl: false,
                reason: 'Nenhuma notícia correspondente foi encontrada.'
            };
        }

        const newsId = matches[0].id;

        // Verifica se a URL original já pertence a outra notícia.
        const [urlConflicts] = await connection.execute(`
            SELECT id
            FROM news
            WHERE source_url_hash = ?
              AND id <> ?
            LIMIT 1
            FOR UPDATE
        `, [
            sourceUrlHash,
            newsId
        ]);

        let result;
        let updatedUrl = false;

        if (urlConflicts.length > 0) {
            // Evita conflito com o índice UNIQUE.
            [result] = await connection.execute(`
                UPDATE news
                SET source = ?
                WHERE id = ?
            `, [
                source,
                newsId
            ]);

        } else {
            // Atualiza a fonte e a URL original.
            [result] = await connection.execute(`
                UPDATE news
                SET source = ?,
                    source_url = ?,
                    source_url_hash = ?
                WHERE id = ?
            `, [
                source,
                source_url,
                sourceUrlHash,
                newsId
            ]);

            updatedUrl = true;
        }

        await connection.commit();

        return {
            affectedRows: result.affectedRows,
            updatedUrl,
            reason: urlConflicts.length > 0
                ? 'A URL já está vinculada a outro registro; somente a fonte foi atualizada.'
                : 'Notícia atualizada.'
        };

    } catch (error) {
        await connection.rollback();
        throw error;

    } finally {
        connection.release();
    }
}
