// Publicação no Instagram e registro (briefing, seção 4, passos 9 e 10).

import { basename, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import pool from '../config/database.js';
import { instagramApi } from './instagram.service.js';

const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const CONTAINER_POLL_ATTEMPTS = 12;
const CONTAINER_POLL_DELAY_MS = 5000;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Interruptor de segurança: só publica de verdade com "true" no .env.
export function isPublishEnabled() {
    return String(process.env.INSTAGRAM_PUBLISH_ENABLED ?? '').trim().toLowerCase() === 'true';
}

// Endereço público da arte: <PUBLIC_BASE_URL>/arts/<arquivo>.jpg
export function buildPublicImageUrl(imagePath, baseUrl = process.env.PUBLIC_BASE_URL) {
    const base = String(baseUrl ?? '').trim().replace(/\/+$/, '');

    if (!/^https:\/\/[^/\s]+/i.test(base)) {
        throw new Error('PUBLIC_BASE_URL precisa ser um endereço https:// público.');
    }

    return `${base}/arts/${encodeURIComponent(basename(imagePath))}`;
}

// O Instagram baixa a imagem desse endereço: confere antes de pedir.
export async function assertPublicImage(imageUrl) {
    let response;

    try {
        response = await fetch(imageUrl, { method: 'HEAD', signal: AbortSignal.timeout(15000) });
    } catch (error) {
        throw new Error(`A arte não está acessível em ${imageUrl} (${error.message}).`);
    }

    const type = response.headers.get('content-type') || '';

    if (!response.ok || !type.includes('image/jpeg')) {
        throw new Error(
            `A arte não está acessível em ${imageUrl} (HTTP ${response.status}, ${type || 'sem tipo'}).`
        );
    }
}

// Erro com o resultado conhecido da tentativa:
//   not_published  com certeza não saiu (pode marcar como falha)
//   unknown        pode ter saído (não repetir; conferir manualmente)
export class PublishOutcomeError extends Error {
    constructor(outcome, message) {
        super(message);
        this.name = 'PublishOutcomeError';
        this.outcome = outcome;
    }
}

// Cria o contêiner, espera ficar pronto, chama onBeforePublish (marca a
// execução como 'publishing') e publica. Em erro na publicação, consulta o
// contêiner para saber se o post saiu.
export async function publishImage({
    token,
    userId,
    imageUrl,
    caption,
    onBeforePublish,
    api = instagramApi,
    pollDelayMs = CONTAINER_POLL_DELAY_MS
}) {
    // Antes de publicar, qualquer erro significa "não saiu".
    let containerId;

    try {
        containerId = await api.createImageContainer(token, userId, { imageUrl, caption });

        let status = 'IN_PROGRESS';

        for (let attempt = 0; attempt < CONTAINER_POLL_ATTEMPTS; attempt++) {
            status = await api.getContainerStatus(token, containerId);

            if (status !== 'IN_PROGRESS') break;

            await sleep(pollDelayMs);
        }

        if (status !== 'FINISHED') {
            throw new Error(`Contêiner do Instagram não ficou pronto (status ${status}).`);
        }

    } catch (error) {
        throw new PublishOutcomeError('not_published', error.message);
    }

    await onBeforePublish();

    try {
        const mediaId = await api.publishContainer(token, userId, containerId);

        return { mediaId, containerId, recovered: false };

    } catch (publishError) {
        let status;

        try {
            status = await api.getContainerStatus(token, containerId);
        } catch {
            throw new PublishOutcomeError(
                'unknown',
                `Erro ao publicar (${publishError.message}) e não foi possível confirmar o resultado.`
            );
        }

        if (status === 'PUBLISHED') {
            const mediaId = await api.getLatestMediaId(token, userId).catch(() => null);

            return { mediaId, containerId, recovered: true };
        }

        if (['FINISHED', 'ERROR', 'EXPIRED'].includes(status)) {
            throw new PublishOutcomeError('not_published', `Instagram recusou a publicação: ${publishError.message}`);
        }

        throw new PublishOutcomeError(
            'unknown',
            `Erro ao publicar (${publishError.message}); contêiner com status ${status}.`
        );
    }
}

// Publicação que com certeza não saiu: a notícia volta a ser candidata.
export async function releaseSelectedNews(newsId) {
    await pool.execute(`
        UPDATE news
        SET status = 'found', selected_at = NULL
        WHERE id = ? AND status = 'selected'
    `, [newsId]);
}

// Registro permanente do que foi publicado + notícia marcada como publicada.
// O índice único de publication_date impede um segundo registro no dia.
export async function recordPublication({ content, imagePath, mediaId }) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [result] = await connection.execute(`
            INSERT INTO publications
                (news_id, ticker, headline, caption, image_path, instagram_media_id, published_at)
            VALUES (?, ?, ?, ?, ?, ?, NOW())
        `, [
            content.newsId,
            content.ticker,
            content.headline,
            content.caption,
            relative(PROJECT_ROOT, imagePath).replace(/\\/g, '/'),
            mediaId
        ]);

        await connection.execute(
            "UPDATE news SET status = 'published' WHERE id = ?",
            [content.newsId]
        );

        await connection.commit();

        return result.insertId;

    } catch (error) {
        await connection.rollback();
        throw error;

    } finally {
        connection.release();
    }
}
