// Dias sem pregão na B3, usados para definir "dia útil".
//
// IMPORTANTE: conferir todo início de ano com o calendário oficial da B3
// (b3.com.br > Calendário de negociação) e registrar exceções abaixo.

// Feriados de data fixa (MM-DD): nacionais + 24/12 e 31/12, quando a B3
// não abre. Consciência Negra (20/11) é feriado nacional desde 2024.
export const FIXED_CLOSED_DAYS = [
    '01-01', // Confraternização Universal
    '04-21', // Tiradentes
    '05-01', // Dia do Trabalho
    '09-07', // Independência
    '10-12', // Nossa Senhora Aparecida
    '11-02', // Finados
    '11-15', // Proclamação da República
    '11-20', // Dia Nacional de Zumbi e da Consciência Negra
    '12-24', // Véspera de Natal (sem pregão)
    '12-25', // Natal
    '12-31'  // Último dia do ano (sem pregão)
];

// Feriados móveis, em dias a partir do Domingo de Páscoa.
export const EASTER_OFFSET_CLOSED_DAYS = [
    -48, // Segunda-feira de Carnaval
    -47, // Terça-feira de Carnaval
    -2,  // Sexta-feira Santa
    60   // Corpus Christi
];

// Exceções pontuais divulgadas pela B3 (YYYY-MM-DD).
export const EXTRA_CLOSED_DAYS = [];
export const EXTRA_OPEN_DAYS = [];
