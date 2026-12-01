import pool from '../config/database.js';

// Universo editorial: os N fundos de maior participação no IFIX.
export const IFIX_TOP_N = 50;

// A lista é baixada de novo quando a cópia salva passa desta idade.
export const IFIX_MAX_AGE_DAYS = 30;

// Endereço usado pelo próprio site da B3 para exibir a carteira do dia.
// Não é uma API documentada: por isso é consultado só ~1 vez por mês
// e a última lista válida fica salva no banco.
const B3_PORTFOLIO_URL =
    'https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay/';

const TICKER_PATTERN = /^[A-Z0-9]{4}\d{2}[A-Z]?$/;

// '1.234,567' -> 1234.567
function parseBrazilianNumber(value) {
    return Number(String(value ?? '').trim().replace(/\./g, '').replace(',', '.'));
}

// 'dd/mm/yy' -> 'yyyy-mm-dd'
function parseB3Date(value) {
    const match = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(String(value ?? '').trim());

    if (!match) return null;

    const [, day, month, year] = match;

    return `20${year}-${month}-${day}`;
}

// Converte a resposta da B3 nos N maiores fundos. Lança erro se a resposta
// parecer incompleta ou quebrada, para nunca substituir uma lista boa.
export function parseIfixPortfolio(data, topN = IFIX_TOP_N) {
    if (!Array.isArray(data?.results)) {
        throw new Error('Resposta da B3 sem a lista de ativos.');
    }

    const funds = data.results.map(item => ({
        ticker: String(item.cod ?? '').trim().toUpperCase(),
        name: String(item.asset ?? '').trim().slice(0, 150),
        part: parseBrazilianNumber(item.part)
    }));

    const invalid = funds.filter(
        fund => !TICKER_PATTERN.test(fund.ticker) || !Number.isFinite(fund.part)
    );

    if (invalid.length > 0) {
        throw new Error(
            `Resposta da B3 com ${invalid.length} ativo(s) em formato inesperado.`
        );
    }

    if (funds.length < topN) {
        throw new Error(
            `Resposta da B3 com apenas ${funds.length} ativo(s); esperado ao menos ${topN}.`
        );
    }

    const referenceDate = parseB3Date(data.header?.date);

    if (!referenceDate) {
        throw new Error('Resposta da B3 sem data de referência válida.');
    }

    const top = [...funds]
        .sort((a, b) => b.part - a.part)
        .slice(0, topN)
        .map((fund, index) => ({ ...fund, ranking: index + 1 }));

    return { referenceDate, totalInIndex: funds.length, funds: top };
}

export async function fetchIfixFromB3() {
    const query = Buffer.from(JSON.stringify({
        language: 'pt-br',
        pageNumber: 1,
        pageSize: 200,
        index: 'IFIX',
        segment: '1'
    })).toString('base64');

    const response = await fetch(B3_PORTFOLIO_URL + query, {
        signal: AbortSignal.timeout(20000),
        headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; FocoNosFiis/1.0)',
            'Accept': 'application/json'
        }
    });

    if (!response.ok) {
        throw new Error(`B3 respondeu HTTP ${response.status}.`);
    }

    return parseIfixPortfolio(await response.json());
}

// Substitui a lista inteira numa única transação.
async function saveIfixComposition({ referenceDate, funds }) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        await connection.query('DELETE FROM ifix_composition');

        await connection.query(`
            INSERT INTO ifix_composition
                (ticker, name, part, ranking, reference_date, updated_at)
            VALUES ?
        `, [funds.map(fund => [
            fund.ticker,
            fund.name,
            fund.part,
            fund.ranking,
            referenceDate,
            new Date()
        ])]);

        await connection.commit();

    } catch (error) {
        await connection.rollback();
        throw error;

    } finally {
        connection.release();
    }
}

export async function refreshIfixComposition() {
    const portfolio = await fetchIfixFromB3();

    await saveIfixComposition(portfolio);

    return portfolio;
}

// Lista vigente de tickers do universo editorial.
// Baixa da B3 quando a cópia salva tem mais de IFIX_MAX_AGE_DAYS dias.
// Se a B3 falhar, segue com a cópia salva e devolve um aviso.
export async function getIfixUniverse() {
    const [[info]] = await pool.execute(`
        SELECT
            COUNT(*) AS total,
            MAX(reference_date) AS reference_date,
            MAX(updated_at) < DATE_SUB(NOW(), INTERVAL ? DAY) AS stale
        FROM ifix_composition
    `, [IFIX_MAX_AGE_DAYS]);

    let warning = null;
    let refreshed = false;

    if (info.total === 0 || info.stale) {
        try {
            await refreshIfixComposition();
            refreshed = true;

        } catch (error) {
            if (info.total === 0) {
                throw new Error(
                    `Lista do IFIX vazia e não foi possível baixá-la da B3: ${error.message}`
                );
            }

            warning = `Lista do IFIX desatualizada; B3 indisponível (${error.message}).`;
        }
    }

    const [rows] = await pool.execute(`
        SELECT ticker, reference_date
        FROM ifix_composition
        ORDER BY ranking
    `);

    return {
        tickers: new Set(rows.map(row => row.ticker)),
        referenceDate: rows[0]?.reference_date ?? null,
        refreshed,
        warning
    };
}
