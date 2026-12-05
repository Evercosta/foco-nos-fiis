// Situação do sistema no terminal (mesmo conteúdo do painel /admin/status):
//
//   npm run status
//
// Só lê o banco; não altera nada.

import 'dotenv/config';

import pool from '../src/config/database.js';
import { getSaoPauloDateTime } from '../src/utils/calendar.js';
import { getSystemStatus } from '../src/services/status.service.js';

function when(value) {
    return value instanceof Date ? getSaoPauloDateTime(value) : (value ?? '-');
}

try {
    const status = await getSystemStatus();

    console.log(`Banco: ${status.database.name} (online)`);
    console.log(
        `Publicação real: ${status.instagram.publishEnabled ? 'ligada' : 'desligada (simulação)'}` +
        ` | Monitoramento: ${status.monitoring.healthcheckConfigured ? 'configurado' : 'não configurado'}`
    );

    const token = status.instagram.token;
    console.log(
        `Chave do Instagram: ${token ? `${token.flavor}, ${token.neverExpires ? 'sem prazo de validade' : `expira em ${when(token.expiresAt)}`}` : 'ainda não usada'}`
    );

    console.log(
        `IFIX: ${status.ifix.funds} fundos, carteira de ${status.ifix.referenceDate ?? '-'}` +
        ` (atualizada em ${when(status.ifix.updatedAt)})`
    );

    console.log(
        `Totais: ${status.totals.publications} publicações, ${status.totals.job_runs} execuções, ` +
        `${status.totals.news} notícias ${JSON.stringify(status.totals.newsByStatus)}`
    );

    console.log(`Dias úteis sem publicar: ${status.businessDaysWithoutPublication ?? '-'}`);

    console.log('\nPrecisa de atenção:');
    console.log(status.attention.length ? status.attention.map(item => `  - ${item}`).join('\n') : '  nada');

    console.log('\nÚltimas execuções:');
    for (const run of status.recentRuns) {
        console.log(`  #${run.id} ${run.run_date} ${run.status.padEnd(10)} ${run.message ?? ''}`);
    }

    console.log('\nÚltimas publicações:');
    for (const pub of status.recentPublications) {
        console.log(`  ${pub.publication_date} ${pub.ticker.padEnd(7)} ${pub.headline}`);
    }

} catch (error) {
    console.error(`Falha ao consultar o status: ${error.message}`);
    process.exitCode = 1;

} finally {
    await pool.end();
}
