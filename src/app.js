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
import aiAnalysisRoutes from './routes/agents/ai-analysis.routes.js';

const app = express();

app.use(helmet());
app.use(express.json());

app.use('/health', healthRoutes);
app.use('/health/database', databaseRoutes);
app.use('/news', newsRoutes);
app.use('/publications', publicationsRoutes);
app.use('/agents', collectionRoutes);
app.use('/agents', urlRecoveryRoutes);
app.use('/agents', articleExtractionRoutes);
app.use('/agents', aiAnalysisRoutes);

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`Foco nos FIIs iniciado na porta ${PORT}`);
});