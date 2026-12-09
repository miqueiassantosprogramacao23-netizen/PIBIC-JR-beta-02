import test from 'node:test';
import assert from 'node:assert/strict';
import { SqliteEssayRepository } from '../src/db/sqlite-repository.js';

test('SqliteEssayRepository cria tabelas, lista temas, salva avaliação e calcula dashboard', async () => {
  const repo = new SqliteEssayRepository({ sqlitePath: ':memory:' });
  try {
    const health = await repo.checkHealth();
    assert.equal(health.connected, true);
    assert.equal(health.engine, 'sqlite');

    const themes = await repo.listThemes();
    assert.equal(themes.length, 4);

    const sessionId = await repo.ensureSession({
      studentName: 'Maria',
      themeId: themes[0].id,
      aiProvider: 'groq',
      aiModel: 'qwen/qwen3-32b'
    });

    await repo.saveMessage({ sessionId, role: 'user', content: 'Minha introdução...' });
    await repo.saveMessage({
      sessionId,
      role: 'assistant',
      content: 'Qual é a sua tese?',
      aiProvider: 'groq',
      latencyMs: 320
    });

    const history = await repo.getSessionHistory(sessionId, 5);
    assert.equal(history.length, 2);

    const subId = await repo.saveSubmission({
      sessionId,
      etapa: 'completa',
      essayText: 'Texto completo de teste...',
      wordCount: 4,
      estimatedLines: 1
    });

    await repo.saveEvaluation({
      sessionId,
      submissionId: subId,
      aiProvider: 'groq',
      aiModel: 'qwen/qwen3-32b',
      metricas: {
        nota_c1: 160,
        nota_c2: 200,
        nota_c3: 160,
        nota_c4: 200,
        nota_c5: 200,
        nota_total: 920,
        risco_nota_zero: false,
        operadores_interparagrafos: 2,
        elementos_c5_presentes: {
          agente: true,
          acao: true,
          meio: true,
          efeito: true,
          detalhamento: true
        },
        erros_categorizados: [
          {
            competencia: 'C1',
            codigo_erro: 'C1_PONTUACAO_VIRGULA',
            descricao: 'Vírgula antes de verbo.',
            gravidade: 'leve'
          }
        ]
      },
      latencyMs: 410,
      usage: { promptTokens: 500, completionTokens: 200 },
      webhookStatus: 'skipped'
    });

    const dashboard = await repo.getDashboardMetrics();
    assert.equal(dashboard.summary.total_avaliacoes, 1);
    assert.equal(dashboard.summary.media_geral, 920);
    assert.equal(dashboard.topErros[0].codigo_erro, 'C1_PONTUACAO_VIRGULA');
  } finally {
    await repo.close();
  }
});
