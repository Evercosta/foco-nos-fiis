// Validação determinística da decisão da IA (briefing, seção 4, passo 7).
// A IA sugere; estas regras decidem se pode publicar.

import {
    HEADLINE_MAX_LENGTH,
    MAX_HASHTAGS,
    CAPTION_MAX_LENGTH,
    DISCLAIMER
} from '../config/editorial-rules.js';

import { isTitleAboutTicker } from './rss.service.js';

const TICKER_PATTERN = /\b[A-Z]{4}\d{2}[A-Z]?\b/g;
const NUMBER_PATTERN = /\d+(?:[.,]\d+)*/g;

// Linguagem de recomendação ou promessa (briefing, seção 7).
// "venda" sozinha não entra: é comum em notícia factual ("venda de imóvel").
const FORBIDDEN_PATTERNS = [
    /\bcompre\b/i,
    /\bcomprem\b/i,
    /\bvend[ae]m? j[aá]\b/i,
    /\bvale a pena\b/i,
    /\brecomend/i,
    /\bgarantid/i,
    /\bimperd[ií]ve/i,
    /\boportunidade de compra\b/i,
    /\blucro certo\b/i,
    /\bn[aã]o perca\b/i
];

const MIN_EVIDENCE_LENGTH = 15;
const MIN_REPEAT_JUSTIFICATION_LENGTH = 20;

// Minúsculas, aspas e traços uniformes, espaços colapsados.
function normalizeText(text) {
    return String(text ?? '')
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[“”«»„]/g, '"')
        .replace(/[‘’‚]/g, "'")
        .replace(/[–—]/g, '-')
        .replace(/\s+/g, ' ')
        .trim();
}

// Números citados num texto, ignorando os dígitos dos tickers (HGLG11)
// e das hashtags.
export function extractNumbers(text) {
    const cleaned = String(text ?? '')
        .replace(TICKER_PATTERN, ' ')
        .replace(/#\S+/g, ' ');

    return [...new Set(cleaned.match(NUMBER_PATTERN) ?? [])];
}

// Hashtags no formato do Instagram: sem '#', espaços ou pontuação na entrada;
// remove inválidas e repetidas e limita a MAX_HASHTAGS.
export function sanitizeHashtags(hashtags) {
    const seen = new Set();
    const result = [];

    for (const raw of Array.isArray(hashtags) ? hashtags : []) {
        const body = String(raw ?? '')
            .normalize('NFC')
            .replace(/^#+/, '')
            .replace(/[^\p{L}\p{N}_]/gu, '');

        if (body.length < 2 || body.length > 40) continue;

        const key = body.toLowerCase();

        if (seen.has(key)) continue;

        seen.add(key);
        result.push(`#${body}`);

        if (result.length === MAX_HASHTAGS) break;
    }

    return result;
}

// Manchete sem o ticker no início (ele já aparece na etiqueta da arte).
export function cleanHeadline(headline, ticker) {
    const withoutTicker = String(headline ?? '')
        .trim()
        .replace(new RegExp(`^(FII\\s+)?${ticker}\\b\\s*[:\\-–—]?\\s*`, 'i'), '');

    return withoutTicker.charAt(0).toUpperCase() + withoutTicker.slice(1);
}

// Legenda final, no formato dos posts do perfil:
// 📊 TICKER: manchete / texto da IA / fonte / aviso fixo / hashtags.
export function buildFinalCaption({ ticker, headline, caption, source, hashtags }) {
    const parts = [
        `📊 ${ticker}: ${headline}`,
        caption.trim(),
        `Fonte: ${source}`,
        DISCLAIMER
    ];

    if (hashtags.length > 0) {
        parts.push(hashtags.join(' '));
    }

    return parts.join('\n\n');
}

// Valida a decisão da IA contra a candidata e o texto do artigo.
//
// decision     resposta da chamada 2
// candidates   Map id -> { id, ticker, title, source, publishedAt, content }
//              (só as candidatas enviadas na chamada 2)
// universe     Set de tickers permitidos
// recentTickers  fundos publicados nos últimos dias úteis
// windowStart, now  'YYYY-MM-DD HH:mm:ss' (Brasília)
//
// Retorna { ok, errors, content } — content traz a legenda final pronta.
export function validateDecision({
    decision,
    candidates,
    universe,
    recentTickers,
    windowStart,
    now
}) {
    const errors = [];

    if (decision?.decision !== 'select') {
        return { ok: false, errors: ['A IA não selecionou nenhuma notícia.'] };
    }

    const candidate = candidates.get(Number(decision.news_id));

    if (!candidate) {
        return {
            ok: false,
            errors: [`news_id ${decision.news_id} não estava entre as candidatas enviadas.`]
        };
    }

    const ticker = String(decision.ticker ?? '').trim().toUpperCase();

    // Fundo e janela -----------------------------------------------------------
    if (ticker !== candidate.ticker) {
        errors.push(`Ticker da IA (${ticker}) difere do ticker da notícia (${candidate.ticker}).`);
    }

    if (!universe.has(candidate.ticker)) {
        errors.push(`${candidate.ticker} não está no universo (50 maiores do IFIX).`);
    }

    if (!isTitleAboutTicker(candidate.title, candidate.ticker)) {
        errors.push('O título da notícia não é centrado no fundo.');
    }

    if (candidate.publishedAt < windowStart || candidate.publishedAt > now) {
        errors.push(`Publicada em ${candidate.publishedAt}, fora da janela (${windowStart} a ${now}).`);
    }

    // Diversidade --------------------------------------------------------------
    if (
        recentTickers.includes(candidate.ticker) &&
        String(decision.repeat_justification ?? '').trim().length < MIN_REPEAT_JUSTIFICATION_LENGTH
    ) {
        errors.push(`${candidate.ticker} foi publicado recentemente e a IA não justificou a repetição.`);
    }

    // Campos -------------------------------------------------------------------
    const headline = cleanHeadline(decision.headline, candidate.ticker);
    const caption = String(decision.caption ?? '').trim();
    const facts = Array.isArray(decision.facts) ? decision.facts : [];

    if (!headline) errors.push('Manchete vazia.');
    if (headline.length > HEADLINE_MAX_LENGTH) {
        errors.push(`Manchete com ${headline.length} caracteres (máximo ${HEADLINE_MAX_LENGTH}).`);
    }

    if (!caption) errors.push('Legenda vazia.');
    if (caption.includes('#')) errors.push('A legenda contém hashtags no corpo do texto.');

    if (facts.length === 0) errors.push('Nenhum fato extraído.');

    // Evidências: cada fato precisa de um trecho literal do artigo -------------
    const articleText = normalizeText(`${candidate.title}\n${candidate.content}`);

    facts.forEach((item, index) => {
        const evidence = normalizeText(item?.evidence);

        if (evidence.length < MIN_EVIDENCE_LENGTH || !articleText.includes(evidence)) {
            errors.push(`Fato ${index + 1}: a evidência não foi encontrada literalmente no artigo.`);
        }
    });

    // Números: tudo o que for publicado precisa estar no artigo ----------------
    const articleNumbers = new Set(extractNumbers(`${candidate.title}\n${candidate.content}`));
    const publishedText = [headline, caption, ...facts.map(item => item?.fact)].join('\n');

    const unknownNumbers = extractNumbers(publishedText).filter(n => !articleNumbers.has(n));

    if (unknownNumbers.length > 0) {
        errors.push(`Números ausentes do artigo: ${unknownNumbers.join(', ')}.`);
    }

    // Linguagem de recomendação ------------------------------------------------
    for (const pattern of FORBIDDEN_PATTERNS) {
        const match = `${headline}\n${caption}`.match(pattern);

        if (match) {
            errors.push(`Linguagem de recomendação/promessa: "${match[0]}".`);
        }
    }

    // Legenda final ------------------------------------------------------------
    const hashtags = sanitizeHashtags(decision.hashtags);
    const finalCaption = buildFinalCaption({
        ticker: candidate.ticker,
        headline,
        caption,
        source: candidate.source,
        hashtags
    });

    if (finalCaption.length > CAPTION_MAX_LENGTH) {
        errors.push(`Legenda final com ${finalCaption.length} caracteres (máximo ${CAPTION_MAX_LENGTH}).`);
    }

    return {
        ok: errors.length === 0,
        errors,
        content: {
            newsId: candidate.id,
            ticker: candidate.ticker,
            source: candidate.source,
            sourceUrl: candidate.sourceUrl,
            headline,
            caption: finalCaption,
            hashtags,
            facts: facts.map(item => ({ fact: item.fact, evidence: item.evidence })),
            justification: decision.justification,
            repeatJustification: decision.repeat_justification || null
        }
    };
}
