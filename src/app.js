import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createRepository } from './db/repository-factory.js';
import { AIProviderError } from './ai/providers/openai-compatible.js';
import { createHealthRouter } from './routes/health.routes.js';
import { createKnowledgeRouter } from './routes/knowledge.routes.js';
import { createTutorRouter } from './routes/tutor.routes.js';
import { createMetricsRouter } from './routes/metrics.routes.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, '../public');

export function createApp(config) {
  const app = express();
  const dbAdapter = createRepository(config.db);
  const { repository } = dbAdapter;
  app.locals.dbAdapter = dbAdapter;

  // Confia no proxy reverso do Render para rate limiting por IP real
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
          imgSrc: ["'self'", 'data:']
        }
      }
    })
  );

  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json({ limit: '256kb' }));

  const aiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Muitas requisições em 1 minuto. Aguarde alguns segundos antes de tentar novamente.' }
  });

  app.use('/api', createHealthRouter({ config, dbAdapter }));
  app.use('/api/knowledge', createKnowledgeRouter({ repository }));
  app.use('/api/tutor', aiLimiter, createTutorRouter({ config, repository }));
  app.use('/api/metrics', createMetricsRouter({ repository, config }));

  app.use(express.static(PUBLIC_DIR));

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'Rota da API não encontrada.' });
    }
    return res.sendFile(join(PUBLIC_DIR, 'index.html'), (err) => {
      if (err) next(err);
    });
  });

  // Error handler centralizado
  app.use((err, _req, res, _next) => {
    if (err instanceof AIProviderError) {
      return res.status(err.statusCode).json({
        error: err.message,
        code: err.code,
        provider: err.provider,
        retryable: err.retryable
      });
    }

    const status = err.statusCode || 500;
    return res.status(status).json({
      error: err.message || 'Erro interno do servidor.'
    });
  });

  return app;
}
