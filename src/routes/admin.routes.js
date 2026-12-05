import { Router } from 'express';
import { getSystemStatus } from '../services/status.service.js';

const router = Router();

// Painel de situação: últimas execuções e publicações, pontos de atenção,
// lista do IFIX, chave do Instagram e totais do banco. Só leitura.
router.get('/status', async (_req, res) => {
    try {
        return res.json(await getSystemStatus());

    } catch (error) {
        console.error('Erro ao montar o status:', error);

        return res.status(503).json({
            database: { online: false, error: error.code ?? null },
            message: 'Não foi possível consultar o banco de dados.'
        });
    }
});

export default router;
