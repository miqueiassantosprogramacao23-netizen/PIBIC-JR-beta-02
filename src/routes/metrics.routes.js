import { Router } from 'express';
import { dispatchSheetsWebhook } from '../integrations/sheets-webhook.js';

export function createMetricsRouter({ repository, config }) {
  const router = Router();

  router.get('/dashboard', async (_req, res) => {
    try {
      const data = await repository.getDashboardMetrics();
      res.json({ connected: true, ...data });
    } catch (error) {
      res.json({
        connected: false,
        error: `Banco indisponível (${error.message}).`,
        summary: {
          total_avaliacoes: 0,
          media_geral: 0,
          media_c1: 0,
          media_c2: 0,
          media_c3: 0,
          media_c4: 0,
          media_c5: 0,
          latencia_media_ms: 0,
          alertas_zero: 0
        },
        topErros: [],
        recent: []
      });
    }
  });

  router.post('/test-webhook', async (_req, res) => {
    const result = await dispatchSheetsWebhook(config?.webhook, {
      timestamp: new Date().toISOString(),
      sessionId: 'teste-conexao-ic',
      studentName: 'Teste Conexão Sheets',
      tema: 'Validação de Webhook Google Apps Script',
      etapa: 'completa',
      provider: config?.ai?.provider || 'groq',
      model: config?.ai?.model || 'qwen/qwen3.8-27b',
      latencyMs: 0,
      metricas: {
        nota_c1: 200,
        nota_c2: 200,
        nota_c3: 200,
        nota_c4: 200,
        nota_c5: 200,
        nota_total: 1000,
        risco_nota_zero: false,
        operadores_interparagrafos: 2,
        erros_categorizados: []
      }
    });

    const httpCode = result.status === 'failed' ? 502 : result.status === 'skipped' ? 400 : 200;
    return res.status(httpCode).json(result);
  });

  return router;
}
