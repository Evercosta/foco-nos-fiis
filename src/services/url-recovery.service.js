import pool from '../config/database.js';

import {
    resolveGoogleNewsUrl
} from './google-news.service.js';

import {
    updateDuplicateNewsSource
} from './news.service.js';

export async function recoverGoogleNewsUrls() {
    const [news] = await pool.execute(`
        SELECT
            id,
            ticker,
            title,
            source,
            source_url
        FROM news
        WHERE source_url LIKE '%news.google.com%'
        ORDER BY id ASC
        LIMIT 20
    `);

    const result = {
        totalFound: news.length,
        resolved: 0,
        updated: 0,
        failed: 0,
        conflicts: 0,
        details: []
    };

    for (const item of news) {
        try {
            const resolved = await resolveGoogleNewsUrl(
                item.source_url
            );

            if (
                !resolved.success ||
                !resolved.resolvedUrl
            ) {
                result.failed++;

                result.details.push({
                    id: item.id,
                    success: false,
                    reason: 'Não foi possível resolver a URL.'
                });

                continue;
            }

            const resolvedHost = new URL(
                resolved.resolvedUrl
            ).hostname;

            if (
                resolvedHost === 'news.google.com' ||
                resolvedHost.endsWith('.google.com')
            ) {
                result.failed++;

                result.details.push({
                    id: item.id,
                    success: false,
                    reason: 'O endereço ainda pertence ao Google.'
                });

                continue;
            }

            result.resolved++;

            const update = await updateDuplicateNewsSource({
                ticker: item.ticker,
                title: item.title,
                source: item.source,
                source_url: resolved.resolvedUrl,
                google_news_url: item.source_url
            });

            if (update.updatedUrl) {
                result.updated++;
            } else if (update.reason?.includes('já está vinculada')) {
                result.conflicts++;
            }

            result.details.push({
                id: item.id,
                success: update.updatedUrl,
                update
            });

        } catch (error) {
            result.failed++;

            result.details.push({
                id: item.id,
                success: false,
                reason: error.message
            });
        }
    }

    return result;
}