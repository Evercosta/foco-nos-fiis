import express from 'express';
import pool from '../../config/database.js';

import {
    extractArticle
} from '../../services/article-extraction.service.js';

import {
    analyzeNews
} from '../../services/ai-analysis.service.js';

const router = express.Router();

router.post('/test-ai-analysis/:id', async (req, res) => {
    try {
        const { id } = req.params;

        // 1. Buscar notícia no banco
        const [news] = await pool.execute(`
            SELECT id, ticker, title, source, source_url, published_at
            FROM news
            WHERE id = ?
            LIMIT 1
        `, [id]);

        if (news.length === 0) {
            return res.status(404).json({
                message: 'Notícia não encontrada.'
            });
        }

        // 2. Extrair conteúdo do artigo
        const article = await extractArticle(news[0].source_url);

        if (!article.success) {
            return res.status(422).json({
                message: 'Não foi possível extrair o artigo.',
                news: news[0],
                result: article
            });
        }

        // 3. Enviar conteúdo para análise da IA
        const analysis = await analyzeNews({
            news: news[0],
            article
        });

        if (!analysis.success) {
            return res.status(502).json({
                message: 'Falha na análise com inteligência artificial.',
                news: news[0],
                result: analysis
            });
        }

        // 4. Retornar resultado
        return res.status(200).json({
            message: analysis.analysis.approved
                ? 'Notícia aprovada pela IA.'
                : 'Notícia rejeitada pela IA.',

            news: news[0],

            extraction: {
                title: article.title,
                publishedAt: article.publishedAt,
                contentLength: article.contentLength
            },

            analysis: analysis.analysis,

            provider: analysis.provider,
            model: analysis.model
        });

    } catch (error) {
        console.error('Erro no teste de análise com IA:', error);

        return res.status(500).json({
            message: 'Erro interno ao testar análise com IA.',
            error: error.message
        });
    }
});

export default router;