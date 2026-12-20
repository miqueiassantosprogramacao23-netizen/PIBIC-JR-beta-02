import { Router } from 'express';
import { listProvidersStatus } from '../ai/provider-factory.js';
import { getOAuthProvidersStatus } from '../auth/oauth.js';
import { getEmailStatus } from '../services/email.service.js';

export function isEphemeralSqlite(config) {
  if (config.db.engine !== 'sqlite') return false;
  const path = String(config.db.sqlitePath || '');
  if (path === ':memory:' || path.startsWith('/tmp/')) return true;
  return config.nodeEnv === 'production' && Boolean(process.env.RENDER);
}

export function createHealthRouter({ config, dbAdapter }) {
  const router = Router();

  router.get('/health', async (_req, res) => {
    let dbStatus;
    try {
      dbStatus = await dbAdapter.checkHealth();
    } catch (error) {
      // Nunca pendurar o health check: responde sempre para o Render não dar timeout.
      dbStatus = {
        engine: config.db.engine,
        connected: false,
        error: error?.message || 'Falha ao verificar banco.'
      };
    }
    res.json({
      ok: true,
      service: 'tutor-socratico-enem',
      environment: config.nodeEnv,
      database: {
        engine: dbStatus.engine,
        connected: Boolean(dbStatus.connected),
        error: dbStatus.error || null,
        ephemeral: isEphemeralSqlite(config)
      },
      ai: {
        activeProvider: config.ai.provider,
        providers: listProvidersStatus(config)
      },
      webhook: {
        configured: Boolean(config.webhook.url)
      },
      oauth: {
        providers: getOAuthProvidersStatus(config)
      },
      email: getEmailStatus(config),
      timestamp: new Date().toISOString()
    });
  });

  return router;
}
