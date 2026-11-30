import Parser from 'rss-parser';
import { resolveGoogleNewsUrl } from './google-news.service.js';

import {
    createNews,
    updateDuplicateNewsSource
} from './news.service.js';

const parser = new Parser({
    customFields: {
        item: ['source']
    }
});

export async function collectNewsForTicker(ticker) {
    const normalizedTicker = ticker.toUpperCase().trim();

    // Monta a pesquisa no Google News RSS.
    const feedUrl = new URL('https://news.google.com/rss/search');

    feedUrl.searchParams.set(
        'q',
        `${normalizedTicker} FII OR fundo imobiliário`
    );

    feedUrl.searchParams.set('hl', 'pt-BR');
    feedUrl.searchParams.set('gl', 'BR');
    feedUrl.searchParams.set('ceid', 'BR:pt-419');

    // Consulta o feed.
    const feed = await parser.parseURL(feedUrl.toString());

    console.log(
        'PRIMEIRA NOTÍCIA DO RSS:',
        JSON.stringify(feed.items[0], null, 2)
    );

    let inserted = 0;
    let duplicated = 0;
    let errors = 0;

    for (const item of feed.items) {

        let originalUrl = item.link;

        try {
            if (!item.title || !item.link) {
                continue;
            }

            const resolved = await resolveGoogleNewsUrl(item.link);

            console.log('LINK RESOLVIDO:', resolved);

            originalUrl = resolved.success && resolved.resolvedUrl
                ? resolved.resolvedUrl
                : item.link;

            const source = item.source || new URL(item.link).hostname;

            await createNews({
                ticker: normalizedTicker,
                title: item.title,
                source,
                source_url: originalUrl,
                published_at: item.pubDate
                    ? new Date(item.pubDate)
                    : null
            });

            inserted++;

        } catch (error) {
            if (error.code === 'ER_DUP_ENTRY') {
                duplicated++;

                if (item.source && item.link) {
                    const updateResult = await updateDuplicateNewsSource({
                        ticker: normalizedTicker,
                        title: item.title,
                        source: item.source,
                        source_url: originalUrl,
                        google_news_url: item.link
                    });

                    console.log(
                        `Duplicidade atualizada: ${item.title}`,
                        updateResult
                    );
                }
            } else {
                errors++;
                console.error(
                    `Erro ao salvar notícia: ${item.title}`,
                    error.message
                );
            }
        }
    }

    return {
        ticker: normalizedTicker,
        totalFound: feed.items.length,
        inserted,
        duplicated,
        errors
    };
}