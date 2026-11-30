import express from 'express';

import {
    recoverGoogleNewsUrls
} from '../../services/url-recovery.service.js';

const router = express.Router();

router.post('/recover-google-urls', async (req, res) => {
    try {
        const result = await recoverGoogleNewsUrls();

        return res.status(200).json({
            message: 'Recuperação de URLs finalizada.',
            result
        });

    } catch (error) {
        console.error(
            'Erro na recuperação de URLs:',
            error
        );

        return res.status(500).json({
            message: 'Erro ao recuperar URLs.',
            error: error.message
        });
    }
});

export default router;