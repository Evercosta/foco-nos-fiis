import Parser from 'rss-parser';

import { resolveGoogleNewsUrl } from './google-news.service.js';
import { createNews, newsExistsByTitle, cleanFeedTitle } from './news.service.js';

import {
    MAX_LOOKBACK_BUSINESS_DAYS,
    MAX_TICKERS_IN_TITLE
} from '../config/editorial-rules.js';

import {
    getBusinessDaysWindowStart,
    getSaoPauloDateTime
} from '../utils/calendar.js';

// O Google News filtra por dias corridos; 7 dias cobrem a janela de até
// 5 dias úteis na maioria das semanas. O corte exato é feito no código.
const FEED_LOOKBACK_DAYS = 7;

// Pausas para não sobrecarregar o Google News (briefing: respeitar limites).
const DELAY_BETWEEN_FEEDS_MS = 3000;
const DELAY_BETWEEN_RESOLUTIONS_MS = 1000;

// Se o Google responder 429 (excesso de requisições), espera e tenta 1 vez.
const RATE_LIMIT_RETRY_DELAY_MS = 30000;

const TICKER_PATTERN = /\b[A-Z]{4}\d{2}[A-Z]?\b/g;

const parser = new Parser({
    timeout: 20000,
    customFields: {
        item: ['source']
    }
});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function buildFeedUrl(ticker) {
    const feedUrl = new URL('https://news.google.com/rss/search');

    // Aspas exigem o ticker exato; when: limita a notícias recentes.
    feedUrl.searchParams.set('q', `"${ticker}" when:${FEED_LOOKBACK_DAYS}d`);
    feedUrl.searchParams.set('hl', 'pt-BR');
    feedUrl.searchParams.set('gl', 'BR');
    feedUrl.searchParams.set('ceid', 'BR:pt-419');

    return feedUrl.toString();
}

// A notícia é sobre o fundo? Exige o ticker no título e descarta resumos
// que listam vários fundos (ex.: "MXRF11, VISC11, HGLG11: FIIs divulgam...").
export function isTitleAboutTicker(title, ticker) {
    const mentioned = new Set(String(title).toUpperCase().match(TICKER_PATTERN) ?? []);

    return mentioned.has(ticker) && mentioned.size <= MAX_TICKERS_IN_TITLE;
}

function emptyStats() {
    return {
        found: 0,          // itens no feed
        outOfWindow: 0,    // sem data ou fora da janela de dias úteis
        notAboutTicker: 0, // ticker fora do título ou resumo de vários fundos
        duplicated: 0,     // já cadastrada
        inserted: 0,
        errors: 0
    };
}

// Coleta as notícias de um ticker publicadas a partir de `since`
// ('YYYY-MM-DD HH:mm:ss', horário de Brasília).
export async function collectNewsForTicker(
    ticker,
    { since = getBusinessDaysWindowStart(MAX_LOOKBACK_BUSINESS_DAYS) } = {}
) {
    const normalizedTicker = ticker.toUpperCase().trim();
    const stats = emptyStats();

    const feed = await parser.parseURL(buildFeedUrl(normalizedTicker));

    stats.found = feed.items.length;

    for (const item of feed.items) {
        try {
            if (!item.title || !item.link) {
                continue;
            }

            const publishedAt = item.pubDate ? new Date(item.pubDate) : null;

            if (
                !publishedAt ||
                Number.isNaN(publishedAt.getTime()) ||
                getSaoPauloDateTime(publishedAt) < since
            ) {
                stats.outOfWindow++;
                continue;
            }

            const source = typeof item.source === 'string' && item.source.trim()
                ? item.source.trim().slice(0, 150)
                : new URL(item.link).hostname;

            const title = cleanFeedTitle(item.title, source).slice(0, 500);

            if (!isTitleAboutTicker(title, normalizedTicker)) {
                stats.notAboutTicker++;
                continue;
            }

            // Checa duplicidade antes de gastar uma requisição resolvendo o link.
            if (await newsExistsByTitle(title)) {
                stats.duplicated++;
                continue;
            }

            const resolved = await resolveGoogleNewsUrl(item.link);
            await sleep(DELAY_BETWEEN_RESOLUTIONS_MS);

            const sourceUrl = resolved.success && resolved.resolvedUrl
                ? resolved.resolvedUrl
                : item.link;

            await createNews({
                ticker: normalizedTicker,
                title,
                source,
                source_url: sourceUrl,
                published_at: publishedAt
            });

            stats.inserted++;

        } catch (error) {
            if (error.code === 'ER_DUP_ENTRY') {
                // Mesma URL já cadastrada com outro título.
                stats.duplicated++;
            } else {
                stats.errors++;
                console.error(`Erro ao salvar notícia (${normalizedTicker}): ${item.title}`, error.message);
            }
        }
    }

    return { ticker: normalizedTicker, ...stats };
}

// Coleta todos os tickers do universo, um feed por vez.
// Uma falha em um ticker não interrompe os demais.
export async function collectUniverseNews(
    tickers,
    { since = getBusinessDaysWindowStart(MAX_LOOKBACK_BUSINESS_DAYS) } = {}
) {
    const totals = { tickers: 0, failedTickers: [], ...emptyStats() };

    for (const ticker of tickers) {
        try {
            let result;

            try {
                result = await collectNewsForTicker(ticker, { since });

            } catch (error) {
                if (!String(error.message).includes('429')) throw error;

                console.warn(`Google News limitou as requisições (${ticker}); nova tentativa em 30 s.`);
                await sleep(RATE_LIMIT_RETRY_DELAY_MS);

                result = await collectNewsForTicker(ticker, { since });
            }

            for (const key of Object.keys(emptyStats())) {
                totals[key] += result[key];
            }

            totals.tickers++;

        } catch (error) {
            totals.failedTickers.push(ticker);
            console.error(`Falha ao consultar o feed de ${ticker}:`, error.message);
        }

        await sleep(DELAY_BETWEEN_FEEDS_MS);
    }

    return totals;
}
