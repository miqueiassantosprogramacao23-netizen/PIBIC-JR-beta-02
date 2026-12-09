import { Router } from 'express';
import { listProvidersStatus } from '../ai/provider-factory.js';

export function createHealthRouter({ config, dbAdapter }) {
  const router = Router();

  router.get('/health', async (_req, res) => {
    const dbStatus = await dbAdapter.checkHealth();
    res.json({
      ok: true,
      service: 'tutor-socratico-enem',
      environment: config.nodeEnv,
      database: {
        engine: dbStatus.engine,
        connected: dbStatus.connected,
        error: dbStatus.error
      },
      ai: {
        activeProvider: config.ai.provider,
        providers: listProvidersStatus(config)
      },
      webhook: {
        configured: Boolean(config.webhook.url)
      },
      timestamp: new Date().toISOString()
    });
  });

  return router;
}
