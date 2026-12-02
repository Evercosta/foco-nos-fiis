import mysql from 'mysql2/promise';

// Horário de Brasília fixo (UTC-3). O Brasil não tem horário de verão
// desde 2019, então o deslocamento é constante. Com isso o app grava e
// compara datas no mesmo fuso, seja no Windows local ou na Hostinger.
// Requer que o .env já tenha sido carregado pelo ponto de entrada
// (src/app.js ou scripts/*.js) com `import 'dotenv/config'`.
export const DB_TIMEZONE = '-03:00';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

// Opções de conexão comuns ao app e ao script de migração.
export function getConnectionOptions() {
    const host = String(process.env.DB_HOST ?? '').trim();

    return {
        host,

        // MySQL 8 sem TLS (caching_sha2_password) precisa buscar a chave pública
        // do servidor. Desde o mysql2 3.26 isso é bloqueado por padrão porque um
        // servidor falso poderia capturar a senha; no próprio computador
        // (localhost) não há esse risco, então só ali é liberado.
        allowPublicKeyRetrieval: LOOPBACK_HOSTS.has(host.toLowerCase()),

        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
        charset: 'utf8mb4',

        // Conversão de objetos Date do JavaScript para DATETIME.
        timezone: DB_TIMEZONE,

        // Colunas DATE voltam como texto 'YYYY-MM-DD' (data de calendário,
        // sem hora nem fuso), no mesmo formato de utils/calendar.js.
        dateStrings: ['DATE']
    };
}

const pool = mysql.createPool({
    ...getConnectionOptions(),
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 0
});

// NOW(), CURRENT_TIMESTAMP e DATE() no MySQL também passam a usar
// o horário de Brasília, independentemente da configuração do servidor.
// Roda antes de qualquer consulta feita na conexão recém-criada.
pool.on('connection', (connection) => {
    connection.query(`SET time_zone = '${DB_TIMEZONE}'`);
});

export default pool;
