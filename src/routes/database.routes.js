import { Router } from 'express';
import { checkDatabaseConnection } from '../services/database.service.js';

const router = Router();

router.get('/', async (req, res) => {
    try {
        const result = await checkDatabaseConnection();

        res.json({
            status: 'online',
            ...result
        });
    } catch (error) {
        console.error('Erro na conexão MySQL:', error);

        res.status(500).json({
            status: 'offline',
            error: error.code,
            message: error.message
        });
    }
});

export default router;