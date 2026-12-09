import { Router } from 'express';

export function createMetricsRouter({ repository }) {
  const router = Router();

  router.get('/dashboard', async (_req, res) => {
    try {
      const data = await repository.getDashboardMetrics();
      res.json({ connected: true, ...data });
    } catch (error) {
      res.json({
        connected: false,
        error: `MySQL não conectado (${error.message}). Inicie o servidor MySQL e execute database/schema.sql.`,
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

  return router;
}
