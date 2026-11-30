import { Router } from 'express';
import {
    createNews,
    checkDuplicateNews
} from '../services/news.service.js';

const router = Router();

router.get('/check', async (req, res) => {
    try {
        const { ticker, title, source_url } = req.query;

        if (!ticker || !title || !source_url) {
            return res.status(400).json({
                error: 'Informe ticker, title e source_url.'
            });
        }

        const result = await checkDuplicateNews({
            ticker,
            title,
            source_url
        });

        return res.json(result);

    } catch (error) {
        console.error('Erro ao consultar duplicidade:', error);

        return res.status(500).json({
            error: 'Não foi possível consultar a notícia.'
        });
    }
});

router.post('/', async (req, res) => {
    try {
        const {
            ticker,
            title,
            source,
            source_url,
            published_at
        } = req.body;

        // Validação dos campos obrigatórios.
        if (!ticker || !title || !source || !source_url) {
            return res.status(400).json({
                error: 'Informe ticker, title, source e source_url.'
            });
        }

        if (ticker.length > 20 || title.length > 500 || source.length > 150) {
            return res.status(400).json({
                error: 'Um ou mais campos ultrapassam o tamanho permitido.'
            });
        }

        // Validação da URL.
        try {
            const url = new URL(source_url);

            if (!['http:', 'https:'].includes(url.protocol)) {
                throw new Error('Protocolo inválido');
            }
        } catch {
            return res.status(400).json({
                error: 'Informe uma URL válida.'
            });
        }

        const news = await createNews({
            ticker,
            title,
            source,
            source_url,
            published_at
        });

        return res.status(201).json({
            message: 'Notícia cadastrada com sucesso.',
            news
        });

    } catch (error) {
        console.error('Erro ao cadastrar notícia:', error);

        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                error: 'Esta notícia já está cadastrada.'
            });
        }

        return res.status(500).json({
            error: 'Não foi possível cadastrar a notícia.'
        });
    }
});

export default router;