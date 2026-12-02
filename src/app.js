// Carrega o .env antes de qualquer outro módulo ler process.env.
import 'dotenv/config';

import express from 'express';
import helmet from 'helmet';

import healthRoutes from './routes/health.routes.js';
import databaseRoutes from './routes/database.routes.js';
import newsRoutes from './routes/news.routes.js';
import publicationsRoutes from './routes/publications.routes.js';
import collectionRoutes from './routes/agents/collection.routes.js';
import urlRecoveryRoutes from './routes/agents/url-recovery.routes.js';
import articleExtractionRoutes from './routes/agents/article-extraction.routes.js';
import { requireAdmin } from './middleware/admin-auth.js';
import { ARTS_DIR } from './services/art.service.js';

// O site só atende requisições: a rotina diária roda à parte, pelo Cron
// (scripts/daily-run.js), sem processo permanente nem setInterval.
const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(express.json({ limit: '100kb' }));

// Públicas -----------------------------------------------------------------

// Artes geradas pela rotina: o Instagram baixa a imagem deste endereço
// público (PUBLIC_BASE_URL/arts/<arquivo>.jpg). Somente arquivos .jpg.
app.use('/arts', (req, res, next) => {
    if (!/^\/[\w.-]+\.jpg$/i.test(req.path)) {
        return res.status(404).end();
    }

    return next();
}, express.static(ARTS_DIR, { index: false, dotfiles: 'ignore', maxAge: '7d' }));

app.use('/health/database', requireAdmin, databaseRoutes);
app.use('/health', healthRoutes);

// Administrativas/de teste: exigem "Authorization: Bearer <ADMIN_TOKEN>" ----

app.use('/news', requireAdmin, newsRoutes);
app.use('/publications', requireAdmin, publicationsRoutes);
app.use('/agents', requireAdmin, collectionRoutes, urlRecoveryRoutes, articleExtractionRoutes);

app.use((_req, res) => {
    res.status(404).json({ error: 'Não encontrado.' });
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`Foco nos FIIs iniciado na porta ${PORT}`);
});
