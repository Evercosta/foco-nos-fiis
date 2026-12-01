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
import { ARTS_DIR } from './services/art.service.js';

const app = express();

app.use(helmet());
app.use(express.json());

// Artes geradas pela rotina: o Instagram baixa a imagem deste endereço
// público (PUBLIC_BASE_URL/arts/<arquivo>.jpg). Somente arquivos .jpg.
app.use('/arts', (req, res, next) => {
    if (!/^\/[\w.-]+\.jpg$/i.test(req.path)) {
        return res.status(404).end();
    }

    return next();
}, express.static(ARTS_DIR, { index: false, dotfiles: 'ignore', maxAge: '7d' }));

app.use('/health', healthRoutes);
app.use('/health/database', databaseRoutes);
app.use('/news', newsRoutes);
app.use('/publications', publicationsRoutes);
app.use('/agents', collectionRoutes);
app.use('/agents', urlRecoveryRoutes);
app.use('/agents', articleExtractionRoutes);

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`Foco nos FIIs iniciado na porta ${PORT}`);
});