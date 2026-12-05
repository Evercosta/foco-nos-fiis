// Carrega o .env antes de qualquer outro módulo ler process.env.
import 'dotenv/config';

import express from 'express';
import helmet from 'helmet';

import healthRoutes from './routes/health.routes.js';
import adminRoutes from './routes/admin.routes.js';
import { requireAdmin } from './middleware/admin-auth.js';
import { ARTS_DIR } from './services/art.service.js';

// O site só atende requisições: a rotina diária roda à parte, pelo Cron
// (scripts/daily-run.js), sem processo permanente nem setInterval.
const app = express();

app.disable('x-powered-by');
app.use(helmet());

// Públicas -----------------------------------------------------------------

// Artes geradas pela rotina: o Instagram baixa a imagem deste endereço
// público (PUBLIC_BASE_URL/arts/<arquivo>.jpg). Somente arquivos .jpg.
app.use('/arts', (req, res, next) => {
    if (!/^\/[\w.-]+\.jpg$/i.test(req.path)) {
        return res.status(404).end();
    }

    return next();
}, express.static(ARTS_DIR, { index: false, dotfiles: 'ignore', maxAge: '7d' }));

// Disponibilidade do site (monitor externo, ex.: UptimeRobot).
app.use('/health', healthRoutes);

// Administrativas: exigem "Authorization: Bearer <ADMIN_TOKEN>" -------------

app.use('/admin', requireAdmin, adminRoutes);

app.use((_req, res) => {
    res.status(404).json({ error: 'Não encontrado.' });
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`Foco nos FIIs iniciado na porta ${PORT}`);
});
