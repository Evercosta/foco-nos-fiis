import pool from '../config/database.js';

export async function checkDatabaseConnection() {
    const connection = await pool.getConnection();

    try {
        const [rows] = await connection.query(
            'SELECT DATABASE() AS database_name, NOW() AS server_time'
        );

        return {
            connected: true,
            database: rows[0].database_name,
            serverTime: rows[0].server_time
        };
    } finally {
        connection.release();
    }
}

export async function getPublicationHistory() {
    const sql = `
        SELECT
            ticker,
            COUNT(*) AS total_publications,
            MAX(published_at) AS last_publication
        FROM publications
        GROUP BY ticker
        ORDER BY last_publication DESC
    `;

    const [rows] = await pool.execute(sql);

    return rows;
}