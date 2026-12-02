// Prepara o banco de dados.
//
//   npm run migrate                  banco vazio: cria tudo (schema.sql);
//                                    banco existente: aplica as migrações novas
//   npm run migrate -- --baseline    marca as migrações atuais como já aplicadas
//                                    (para bancos montados à mão, como o local)
//
// As migrações aplicadas ficam registradas na tabela schema_migrations.

import 'dotenv/config';

import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

import { getConnectionOptions, DB_TIMEZONE } from '../src/config/database.js';
import { planMigrations } from '../src/services/migration-plan.js';

const DATABASE_DIR = fileURLToPath(new URL('../database/', import.meta.url));
const MIGRATIONS_DIR = `${DATABASE_DIR}migrations/`;

const baseline = process.argv.includes('--baseline');

const connection = await mysql.createConnection({
    ...getConnectionOptions(),
    multipleStatements: true
});

async function record(names) {
    for (const name of names) {
        await connection.execute(
            'INSERT IGNORE INTO schema_migrations (name, applied_at) VALUES (?, NOW())',
            [name]
        );
    }
}

async function runFile(path) {
    await connection.query(await readFile(path, 'utf8'));
}

try {
    await connection.query(`SET time_zone = '${DB_TIMEZONE}'`);

    await connection.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          name varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
          applied_at datetime NOT NULL,
          PRIMARY KEY (name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const [appliedRows] = await connection.query('SELECT name FROM schema_migrations');

    const [[{ total }]] = await connection.query(`
        SELECT COUNT(*) AS total
        FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name <> 'schema_migrations'
    `);

    const files = (await readdir(MIGRATIONS_DIR))
        .filter(file => file.endsWith('.sql'))
        .sort();

    const plan = planMigrations({
        files,
        applied: appliedRows.map(row => row.name),
        hasTables: total > 0,
        baseline
    });

    switch (plan.action) {
        case 'refuse':
            console.error(plan.reason);
            process.exitCode = 1;
            break;

        case 'none':
            console.log('Banco atualizado: nenhuma migração pendente.');
            break;

        case 'baseline':
            await record(plan.files);
            console.log(
                plan.files.length > 0
                    ? `Marcadas como aplicadas (sem executar): ${plan.files.join(', ')}`
                    : 'Nada a marcar: todas as migrações já estavam registradas.'
            );
            break;

        case 'schema':
            console.log('Banco vazio: criando as tabelas pelo database/schema.sql...');
            await runFile(`${DATABASE_DIR}schema.sql`);
            await record(plan.files);
            console.log(`Pronto. Migrações registradas: ${plan.files.join(', ')}`);
            break;

        case 'apply':
            for (const file of plan.files) {
                console.log(`Aplicando ${file}...`);
                await runFile(`${MIGRATIONS_DIR}${file}`);
                await record([file]);
            }
            console.log('Pronto.');
            break;
    }

} catch (error) {
    console.error(`Falha na migração: ${error.message}`);
    process.exitCode = 1;

} finally {
    await connection.end();
}
