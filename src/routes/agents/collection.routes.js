import { Router } from 'express';
import { collectNewsForTicker } from '../../services/rss.service.js';

const router = Router();

// Coleta manual de um único ticker (teste). A coleta diária completa roda
// em scripts/daily-run.js; a seleção, em `npm run select` (teste sem gravar).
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

export default router;
