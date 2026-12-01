import pool from '../config/database.js';
import { getIfixUniverse } from './ifix.service.js';

// Calcula a data limite considerando cinco dias úteis anteriores.
function getBusinessDaysLimit() {
    const date = new Date();

    let businessDays = 0;

    while (businessDays < 5) {
        date.setDate(date.getDate() - 1);

        const day = date.getDay();

        if (day !== 0 && day !== 6) {
            businessDays++;
        }
    }

    return date.toISOString().slice(0, 10);
}

// Pontuação baseada na relevância do título.
function calculateRelevance(title) {
    const normalized = title.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();

    let score = 0;

    const keywords = [
        { words: ['fato relevante'], points: 40 },
        { words: ['dividendo', 'rendimentos', 'distribuicao'], points: 30 },
        { words: ['resultado', 'lucro', 'prejuizo'], points: 25 },
        { words: ['relatorio gerencial'], points: 20 },
        { words: ['aquisicao', 'venda de ativo', 'desinvestimento'], points: 25 },
        { words: ['emissao', 'oferta de cotas'], points: 20 },
        { words: ['vacancia', 'inadimplencia'], points: 15 }
    ];

    for (const keyword of keywords) {
        if (keyword.words.some(word => normalized.includes(word))) {
            score += keyword.points;
        }
    }

    return score;
}

// Pontuação baseada na data da notícia.
function calculateRecency(date) {
    const publishedDate = new Date(date);
    const now = new Date();

    const difference = Math.floor(
        (now - publishedDate) / (1000 * 60 * 60 * 24)
    );

    if (difference <= 0) return 50;
    if (difference === 1) return 40;
    if (difference === 2) return 30;
    if (difference === 3) return 20;
    if (difference === 4) return 10;
    if (difference === 5) return 5;

    return 0;
}

// Pontuação baseada no histórico de publicações do fundo.
function calculateDiversification(ticker, history) {
    const publication = history.find(
        item => item.ticker === ticker
    );

    if (!publication) return 30;

    const lastPublication = new Date(publication.last_publication);
    const now = new Date();

    const days = Math.floor(
        (now - lastPublication) / (1000 * 60 * 60 * 24)
    );

    if (days >= 5) return 30;
    if (days === 4) return 20;
    if (days === 3) return 15;
    if (days === 2) return 5;
    if (days <= 1) return -20;

    return 0;
}

export async function selectBestNews() {
    const connection = await pool.getConnection();

    // Libera notícias selecionadas há mais de 24 horas
    // que não chegaram à etapa de publicação.
    await connection.execute(`
        UPDATE news
        SET
            status = 'found',
            selected_at = NULL
        WHERE status = 'selected'
        AND selected_at < DATE_SUB(NOW(), INTERVAL 24 HOUR)
    `);

    try {
        const limitDate = getBusinessDaysLimit();

        // Busca notícias ainda não selecionadas ou publicadas.
        const [news] = await connection.execute(`
            SELECT
                id,
                ticker,
                title,
                source,
                source_url,
                published_at,
                created_at
            FROM news
            WHERE status = 'found'
              AND DATE(COALESCE(published_at, created_at)) >= ?
            ORDER BY COALESCE(published_at, created_at) DESC
        `, [limitDate]);

        if (news.length === 0) {
            return {
                selected: false,
                message: 'Nenhuma notícia elegível encontrada.'
            };
        }

        // Consulta histórico de publicações.
        const [history] = await connection.execute(`
            SELECT
                ticker,
                MAX(published_at) AS last_publication
            FROM publications
            GROUP BY ticker
        `);

        const { tickers: ifixTickers } = await getIfixUniverse();

        // Calcula a pontuação de cada notícia.
        const rankedNews = news.map(item => {
            const date = item.published_at || item.created_at;

            const relevance = calculateRelevance(item.title);
            const recency = calculateRecency(date);
            const diversification = calculateDiversification(
                item.ticker,
                history
            );

            const ifixBonus = ifixTickers.has(item.ticker) ? 20 : 0;

            return {
                ...item,
                score: relevance + recency + diversification + ifixBonus,
                scores: {
                    relevance,
                    recency,
                    diversification,
                    ifixBonus
                }
            };
        });

        // Maior pontuação primeiro.
        rankedNews.sort((a, b) => b.score - a.score);

        const selected = rankedNews[0];

        // Marca a notícia como selecionada.
        await connection.execute(`
            UPDATE news
            SET
                status = 'selected',
                selected_at = NOW()
            WHERE id = ?
        `, [selected.id]);

        return {
            selected: true,
            totalCandidates: news.length,
            news: {
                id: selected.id,
                ticker: selected.ticker,
                title: selected.title,
                source: selected.source,
                source_url: selected.source_url,
                score: selected.score,
                scores: selected.scores
            }
        };

    } finally {
        connection.release();
    }
}