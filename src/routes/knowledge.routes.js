import { Router } from 'express';
import {
  getMatriz,
  getConectivos,
  getRepertorios,
  getRedacoes
} from '../ai/knowledge-loader.js';

export function createKnowledgeRouter({ repository }) {
  const router = Router();

  router.get('/matriz', (_req, res) => {
    res.json(getMatriz());
  });

  router.get('/conectivos', (_req, res) => {
    res.json(getConectivos());
  });

  router.get('/repertorios', (_req, res) => {
    res.json(getRepertorios());
  });

  router.get('/exemplos', (_req, res) => {
    res.json(getRedacoes());
  });

  router.get('/temas', async (_req, res) => {
    // Tenta buscar do MySQL; se o banco ainda não estiver ligado, entrega os temas da base local
    try {
      const themes = await repository.listThemes();
      if (themes.length > 0) {
        return res.json({ source: 'database', themes });
      }
    } catch {
      // Fallback silencioso para temas padrão da base de conhecimento
    }

    const fallbackThemes = getRedacoes().redacoes.map((r, idx) => ({
      id: idx + 1,
      slug: r.id,
      titulo: r.tema,
      eixo_tematico: 'Tema Oficial ENEM',
      ano_referencia: r.ano,
      textos_motivadores_resumo: `Referência oficial ENEM ${r.ano} com modelo Nota 1000 comentado.`
    }));

    return res.json({ source: 'knowledge-base', themes: fallbackThemes });
  });

  return router;
}
