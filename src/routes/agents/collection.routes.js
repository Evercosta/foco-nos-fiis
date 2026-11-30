import { Router } from 'express';
import { collectNewsForTicker } from '../../services/rss.service.js';
import { selectBestNews } from '../../services/news-selection.service.js';

const router = Router();

router.post('/collect-news', async (req, res) => {
    try {
        const { ticker } = req.body;

        if (!ticker || typeof ticker !== 'string') {
            return res.status(400).json({
                error: 'Informe um ticker válido.'
            });
        }

        const result = await collectNewsForTicker(ticker);

        return res.json({
            message: 'Coleta finalizada.',
            result
        });

    } catch (error) {
        console.error('Erro na coleta de notícias:', error);

        return res.status(500).json({
            error: 'Não foi possível realizar a coleta.'
        });
    }
});

router.post('/select-news', async (req, res) => {
    try {
        const result = await selectBestNews();

        return res.json(result);

    } catch (error) {
        console.error('Erro ao selecionar notícia:', error);

        return res.status(500).json({
            error: 'Não foi possível selecionar uma notícia.'
        });
    }
});

export default router;