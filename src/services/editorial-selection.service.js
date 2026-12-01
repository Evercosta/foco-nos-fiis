// Seleção editorial (briefing, seções 3 e 4, passos 5 a 7):
// janela progressiva -> triagem por IA -> leitura dos artigos ->
// decisão por IA -> validação no backend.

import pool from '../config/database.js';
import { getAiProvider } from '../ai/index.js';

import {
    EDITORIAL_SYSTEM_PROMPT,
    TRIAGE_SCHEMA,
    DECISION_SCHEMA,
    buildTriagePrompt,
    buildDecisionPrompt
} from '../ai/editorial-prompts.js';

import {
    MAX_LOOKBACK_BUSINESS_DAYS,
    RECENT_TICKER_BUSINESS_DAYS,
    MAX_VERSIONS_PER_TICKER,
    MAX_TRIAGE_CANDIDATES,
    SHORTLIST_SIZE,
    MAX_SELECTION_ROUNDS,
    ARTICLE_MIN_CHARS,
    ARTICLE_MAX_CHARS
} from '../config/editorial-rules.js';

import {
    getSaoPauloDateTime,
    getLast24HoursStart,
    getBusinessDaysWindowStart,
    subtractBusinessDays
} from '../utils/calendar.js';

import { extractArticle } from './article-extraction.service.js';
import { resolveGoogleNewsUrl } from './google-news.service.js';
import { validateDecision } from './editorial-validation.js';

// Janelas em ordem: 24h, depois 1..5 dias úteis (briefing: ampliação
// progressiva, no máximo cinco dias úteis).
function buildWindows(runDate) {
    const windows = [{ label: 'últimas 24 horas', start: getLast24HoursStart() }];

    for (let days = 1; days <= MAX_LOOKBACK_BUSINESS_DAYS; days++) {
        windows.push({
            label: `${days} dia(s) útil(eis)`,
            start: getBusinessDaysWindowStart(days, runDate)
        });
    }

    // A de 24h pode começar depois da de 1 dia útil; mantém ordem crescente
    // de abrangência e remove repetidas.
    return windows
        .sort((a, b) => b.start.localeCompare(a.start))
        .filter((w, i, all) => i === 0 || w.start !== all[i - 1].start);
}

async function loadRecentTickers(runDate) {
    const since = subtractBusinessDays(runDate, RECENT_TICKER_BUSINESS_DAYS);

    const [rows] = await pool.execute(
        'SELECT DISTINCT ticker FROM publications WHERE publication_date >= ?',
        [since]
    );

    return rows.map(row => row.ticker).sort();
}

// Notícias elegíveis na janela: status 'found', do universo, nunca publicadas.
async function loadCandidates(windowStart, universe) {
    const tickers = [...universe];

    if (tickers.length === 0) return [];

    const [rows] = await pool.query(`
        SELECT n.id, n.ticker, n.title, n.source, n.source_url, n.published_at
        FROM news n
        LEFT JOIN publications p ON p.news_id = n.id
        WHERE n.status = 'found'
          AND p.id IS NULL
          AND n.published_at >= ?
          AND n.published_at <= NOW()
          AND n.ticker IN (?)
        ORDER BY n.published_at DESC, n.id DESC
    `, [windowStart, tickers]);

    return rows.map(row => ({
        id: row.id,
        ticker: row.ticker,
        title: row.title,
        source: row.source,
        sourceUrl: row.source_url,
        publishedAt: getSaoPauloDateTime(row.published_at)
    }));
}

// Até N versões por fundo e um total máximo, das mais recentes.
function limitCandidates(candidates) {
    const perTicker = new Map();
    const result = [];

    for (const candidate of candidates) {
        const count = perTicker.get(candidate.ticker) ?? 0;

        if (count >= MAX_VERSIONS_PER_TICKER) continue;

        perTicker.set(candidate.ticker, count + 1);
        result.push(candidate);

        if (result.length === MAX_TRIAGE_CANDIDATES) break;
    }

    return result;
}

async function markNews(ids, status) {
    if (ids.length === 0) return;

    await pool.query(
        `UPDATE news SET status = ?, selected_at = IF(? = 'selected', NOW(), selected_at)
         WHERE id IN (?)`,
        [status, status, ids]
    );
}

// Lê o artigo. Link ainda do Google News é resolvido de novo; portal que
// bloqueia (403) não é contornado (briefing, seção 9).
async function readArticle(candidate) {
    let url = candidate.sourceUrl;

    if (new URL(url).hostname.endsWith('news.google.com')) {
        const resolved = await resolveGoogleNewsUrl(url);

        if (!resolved.success || !resolved.resolvedUrl) {
            return { ok: false, reason: 'link do Google News não resolvido' };
        }

        url = resolved.resolvedUrl;
    }

    const article = await extractArticle(url);

    if (!article.success) {
        return { ok: false, reason: article.error };
    }

    if (article.content.length < ARTICLE_MIN_CHARS) {
        return { ok: false, reason: `texto curto demais (${article.content.length} caracteres)` };
    }

    return {
        ok: true,
        article: {
            ...candidate,
            sourceUrl: article.finalUrl || url,
            content: article.content.slice(0, ARTICLE_MAX_CHARS)
        }
    };
}

// Executa a seleção. Com dryRun = true não grava nada no banco.
//
// Retorna { selected, content?, reason, aiModel, aiCalls, log }.
export async function runEditorialSelection({ runDate, universe, dryRun = false }) {
    const ai = getAiProvider();
    const aiModel = `${ai.name}:${ai.model}`;
    const log = [];

    let aiCalls = 0;
    let rounds = 0;
    let lastReason = 'Nenhuma notícia elegível na janela de até 5 dias úteis.';

    const recentTickers = await loadRecentTickers(runDate);
    const evaluated = new Set();
    let previousPoolKey = '';

    for (const window of buildWindows(runDate)) {
        if (rounds >= MAX_SELECTION_ROUNDS) {
            log.push(`Limite de ${MAX_SELECTION_ROUNDS} rodadas atingido.`);
            break;
        }

        const candidates = limitCandidates(
            (await loadCandidates(window.start, universe)).filter(c => !evaluated.has(c.id))
        );

        // Janela sem candidatas, ou sem nenhuma nova em relação à anterior.
        const poolKey = candidates.map(c => c.id).join(',');

        if (candidates.length === 0 || poolKey === previousPoolKey) {
            continue;
        }

        previousPoolKey = poolKey;
        rounds++;

        const now = getSaoPauloDateTime();
        const context = { today: now, since: window.start, recentTickers };

        log.push(`Janela ${window.label} (desde ${window.start}): ${candidates.length} candidata(s).`);

        // Chamada 1: triagem -------------------------------------------------------
        const triage = await ai.generateJson({
            system: EDITORIAL_SYSTEM_PROMPT,
            prompt: buildTriagePrompt({ ...context, candidates }),
            schema: TRIAGE_SCHEMA
        });
        aiCalls++;

        const byId = new Map(candidates.map(c => [c.id, c]));

        const shortlist = (triage.shortlist ?? [])
            .map(item => byId.get(Number(item.id)))
            .filter(Boolean)
            .filter((c, i, all) => all.indexOf(c) === i)
            .slice(0, SHORTLIST_SIZE);

        if (shortlist.length === 0) {
            lastReason = 'A triagem não encontrou notícia que mereça publicação.';
            log.push(lastReason);
            continue;
        }

        log.push(`Triagem: ${shortlist.map(c => `#${c.id} ${c.ticker}`).join(', ')}.`);

        // Leitura dos artigos -------------------------------------------------------
        const articles = [];
        const unreadable = [];

        for (const candidate of shortlist) {
            evaluated.add(candidate.id);

            const result = await readArticle(candidate)
                .catch(error => ({ ok: false, reason: error.message }));

            if (result.ok) {
                articles.push(result.article);
            } else {
                unreadable.push(candidate.id);
                log.push(`#${candidate.id} ${candidate.ticker} descartada: ${String(result.reason).replace(/\.+$/, '')}.`);
            }
        }

        if (!dryRun) {
            await markNews(unreadable, 'discarded');
        }

        if (articles.length === 0) {
            lastReason = 'Nenhum artigo da triagem pôde ser lido.';
            continue;
        }

        // Chamada 2: decisão --------------------------------------------------------
        const decision = await ai.generateJson({
            system: EDITORIAL_SYSTEM_PROMPT,
            prompt: buildDecisionPrompt({ ...context, articles }),
            schema: DECISION_SCHEMA
        });
        aiCalls++;

        if (decision.decision !== 'select') {
            lastReason = `A IA não escolheu nenhuma: ${decision.justification || 'sem motivo informado'}`;
            log.push(lastReason);
            continue;
        }

        // Validação -----------------------------------------------------------------
        const validation = validateDecision({
            decision,
            candidates: new Map(articles.map(a => [a.id, a])),
            universe,
            recentTickers,
            windowStart: window.start,
            now
        });

        if (!validation.ok) {
            lastReason = `Escolha da IA (#${decision.news_id}) reprovada na validação: ${validation.errors.join(' ')}`;
            log.push(lastReason);
            continue;
        }

        if (!dryRun) {
            await markNews([validation.content.newsId], 'selected');
        }

        log.push(`Selecionada #${validation.content.newsId} ${validation.content.ticker}.`);

        return {
            selected: true,
            content: validation.content,
            reason: validation.content.justification,
            aiModel,
            aiCalls,
            log
        };
    }

    return { selected: false, reason: lastReason, aiModel, aiCalls, log };
}
