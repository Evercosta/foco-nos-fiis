// Força a atualização da lista dos 50 maiores fundos do IFIX a partir da B3.
// Normalmente não é necessário: a rotina diária já atualiza a lista
// quando ela tem mais de 30 dias.
//
//   npm run update-ifix

import 'dotenv/config';

import pool from '../src/config/database.js';
import { refreshIfixComposition } from '../src/services/ifix.service.js';

try {
    const { referenceDate, totalInIndex, funds } = await refreshIfixComposition();

    console.log(
        `Lista atualizada: ${funds.length} maiores de ${totalInIndex} fundos ` +
        `do IFIX (carteira de ${referenceDate}).`
    );

    for (const fund of funds) {
        console.log(
            `${String(fund.ranking).padStart(2)}. ${fund.ticker.padEnd(7)} ` +
            `${fund.part.toFixed(3).padStart(6)}%  ${fund.name}`
        );
    }

} catch (error) {
    console.error(`Falha ao atualizar a lista do IFIX: ${error.message}`);
    process.exitCode = 1;

} finally {
    await pool.end();
}
