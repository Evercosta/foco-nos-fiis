import { Router } from 'express';
import { getPublicationHistory } from '../services/database.service.js';

const router = Router();

router.get('/history', async (req, res) => {
    try {
        const history = await getPublicationHistory();

        return res.json({
            total: history.length,
            history
        });

    } catch (error) {
        console.error('Erro ao consultar histórico:', error);

        return res.status(500).json({
            error: 'Não foi possível consultar o histórico.'
        });
    }
});

export default router;