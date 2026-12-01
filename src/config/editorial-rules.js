// Regras editoriais fixas do briefing, usadas pelo backend.

// Janela máxima de busca: notícias de até 5 dias úteis anteriores.
export const MAX_LOOKBACK_BUSINESS_DAYS = 5;

// Títulos que citam mais fundos que isto são resumos/listas de vários FIIs,
// não uma notícia sobre um fundo específico.
export const MAX_TICKERS_IN_TITLE = 2;

// Diversidade: evitar repetir fundo publicado nos últimos N dias úteis,
// salvo notícia extraordinária com justificativa da IA.
export const RECENT_TICKER_BUSINESS_DAYS = 5;

// Seleção por IA ------------------------------------------------------------

// Versões (portais) por fundo e total de candidatas enviadas à triagem.
export const MAX_VERSIONS_PER_TICKER = 3;
export const MAX_TRIAGE_CANDIDATES = 40;

// Quantas a triagem devolve para leitura completa.
export const SHORTLIST_SIZE = 3;

// Cada rodada = triagem + decisão (2 chamadas). Normalmente basta 1 rodada;
// as demais só acontecem ao ampliar a janela por falta de candidata elegível.
export const MAX_SELECTION_ROUNDS = 3;

// Texto do artigo enviado à IA.
export const ARTICLE_MIN_CHARS = 400;
export const ARTICLE_MAX_CHARS = 8000;

// Conteúdo final ------------------------------------------------------------

export const HEADLINE_MAX_LENGTH = 90;
export const MAX_HASHTAGS = 5;

// Limite de legenda do Instagram.
export const CAPTION_MAX_LENGTH = 2200;

// Aviso educativo fixo, acrescentado pelo backend (não pela IA),
// no mesmo texto já usado nos posts do perfil.
export const DISCLAIMER =
    '⚠️ Conteúdo educativo, não é recomendação de investimento. ' +
    'Consulte um profissional certificado antes de investir.';
