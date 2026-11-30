import express from 'express';
import pool from '../../config/database.js';

import {
    extractArticle
} from '../../services/article-extraction.service.js';

const router = express.Router();

router.post('/test-article-extraction/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const [news] = await pool.execute(`
            SELECT id, ticker, title, source, source_url
            FROM news
            WHERE id = ?
            LIMIT 1
        `, [id]);

        if (news.length === 0) {
            return res.status(404).json({
                message: 'Notícia não encontrada.'
            });
        }

        const article = await extractArticle(news[0].source_url);

        if (!article.success) {
            return res.status(422).json({
                message: 'Não foi possível extrair o artigo.',
                news: news[0],
                result: article
            });
        }

        return res.status(200).json({
            message: 'Extração concluída.',
            news: news[0],
            result: article
        });

    } catch (error) {
        console.error('Erro no teste de extração:', error);

        return res.status(500).json({
            message: 'Erro interno ao testar extração.',
            error: error.message
        });
    }
});

export default router;