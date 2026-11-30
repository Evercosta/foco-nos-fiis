import { Router } from 'express';

const router = Router();

router.get('/', (req, res) => {
    res.json({
        application: 'Foco nos FIIs',
        status: 'online',
        timestamp: new Date().toISOString()
    });
});

export default router;