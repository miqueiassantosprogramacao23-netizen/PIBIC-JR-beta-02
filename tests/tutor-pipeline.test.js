import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { getConfig } from '../src/config/env.js';
import { createApp } from '../src/app.js';

const ESSAY = `Hoje em dia, a herança africana é muito importante para a sociedade brasileira. A gente precisa valorizar essa cultura, pois ela faz parte da nossa identidade. Nesse sentido, é fundamental discutir o tema.

Em primeira análise, a herança africana sofre com o racismo e a invisibilidade. A sociedade brasileira ainda não reconhece a contribuição africana. Além disso, a escola não ensina a história africana de forma adequada.

Ademais, a mídia representa a cultura africana de forma estereotipada. A população negra continua sendo invisibilizada. Dessa forma, é preciso mudar essa realidade.

Portanto, o governo deve criar políticas públicas para valorizar a herança africana. É importante que a sociedade se mobilize.`;

const TEMA = 'Desafios para a valorização da herança africana no Brasil';

function mockContent() {
  return {
    mensagem_tutor: 'Falta detalhar o meio da proposta. Qual instrumento concreto o governo usaria?',
    feedback_aluno: {
      nivel_alerta: 'atencao',
      elogio_pontual: 'Você organizou os parágrafos na ordem esperada.',
      trecho_elogio: 'Em primeira análise, a herança africana sofre com o racismo',
      diagnostico_resumido: 'A estrutura está reconhecível, mas a C5 não detalha meio nem efeito.',
      perguntas_socraticas: ['Quem executa?', 'Por meio de qual instrumento?'],
      foco_prioritario: 'C5',
      proximo_passo: 'Reescreva apenas a conclusão.'
    },
    metricas_sistema: {
      nivel_c1: 4,
      nivel_c2: 4,
      nivel_c3: 4,
      nivel_c4: 4,
      nivel_c5: 5,
      risco_nota_zero: false,
      motivo_zero: null,
      operadores_interparagrafos: 2,
      elementos_c5_presentes: {
        agente: true,
        acao: true,
        meio: false,
        efeito: false,
        detalhamento: false
      },
      erros_categorizados: [
        {
          competencia: 'C1',
          codigo_erro: 'INFORMALIDADE',
          descricao: "Marcador de informalidade 'a gente'.",
          gravidade: 'media',
          linha: 1,
          trecho: 'A gente precisa valorizar'
        },
        {
          competencia: 'C2',
          codigo_erro: 'REPERTORIO_INVENTADO',
          descricao: 'Repertório que não existe no texto.',
          gravidade: 'grave',
          linha: 2,
          trecho: 'Segundo o filósofo inventado XYZ'
        }
      ]
    }
  };
}

function startMockProvider() {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      const payload = {
        id: 'chatcmpl-mock',
        object: 'chat.completion',
        created: 0,
        model: 'mock-socratic',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: JSON.stringify(mockContent()) },
            finish_reason: 'stop'
          }
        ],
        usage: { prompt_tokens: 600, completion_tokens: 200, total_tokens: 800 }
      };
      const raw = JSON.stringify(payload);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(raw);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

test('POST /api/tutor/analyze valida evidências, calcula nota no código e audita o resultado', async () => {
  const mock = await startMockProvider();
  const { port: mockPort } = mock.address();

  const config = getConfig({
    PORT: '0',
    DB_ENGINE: 'sqlite',
    SQLITE_PATH: ':memory:',
    AI_PROVIDER: 'local',
    AI_MODEL: 'mock-socratic',
    LOCAL_AI_BASE_URL: `http://127.0.0.1:${mockPort}/v1`
  });

  const app = createApp(config);
  const server = app.listen(0);

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const res = await fetch(`${baseUrl}/api/tutor/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'verify',
        etapa: 'completa',
        tema: TEMA,
        essayText: ESSAY,
        studentName: 'teste-pipeline',
        recordToSheets: false
      })
    });

    assert.equal(res.status, 200);
    const data = await res.json();
    const metricas = data.metricas_sistema;

    // Notas derivadas de níveis, não copiadas do modelo.
    assert.equal(metricas.nota_c1, 160);
    assert.equal(metricas.nota_c2, 160);
    assert.equal(metricas.nota_c3, 160);
    assert.equal(metricas.nota_c4, 160);
    assert.equal(metricas.nota_c5, 120, 'C5 sem meio/efeito/detalhamento não passa de 120');
    assert.equal(metricas.nota_total, 760);
    assert.equal(metricas.nota_maxima, 1000);

    // Evidência inventada foi descartada; nenhum erro é sintetizado pelo código.
    assert.equal(data.auditoria.evidencias.aceitos, 1);
    assert.equal(data.auditoria.evidencias.descartados, 1);
    assert.equal(data.auditoria.erros_sintetizados, 0);
    assert.equal(metricas.erros_categorizados.length, 1);
    for (const erro of metricas.erros_categorizados) {
      assert.ok(erro.trecho, `erro sem trecho: ${erro.codigo_erro}`);
      assert.ok(
        ESSAY.toLowerCase().includes(erro.trecho.toLowerCase()),
        `trecho não literal: ${erro.trecho}`
      );
      assert.ok(erro.linha >= 1);
      assert.doesNotMatch(erro.descricao, /Revise o trecho/i);
    }

    // Competências sem apontamento real não ganham erro inventado.
    assert.ok(
      !metricas.erros_categorizados.some((erro) => ['C2', 'C3', 'C4', 'C5'].includes(erro.competencia))
    );

    assert.equal(data.auditoria.prompt_version, '2026-12-18.1');
    assert.equal(data.auditoria.matriz_version, 'ENEM-2024+');
    assert.ok(metricas.faixa_nota.minimo <= metricas.nota_total);
    assert.ok(metricas.faixa_nota.maximo >= metricas.nota_total);
    assert.equal(data.feedback_aluno.acerto_verificado, true);

    // Duas passadas reportam mediana e variação.
    const multi = await fetch(`${baseUrl}/api/tutor/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'verify',
        etapa: 'completa',
        tema: TEMA,
        essayText: ESSAY,
        passes: 2,
        recordToSheets: false
      })
    });
    assert.equal(multi.status, 200);
    const multiData = await multi.json();
    assert.equal(multiData.consistencia.passadas, 2);
    assert.equal(multiData.consistencia.notas.length, 2);
    assert.equal(multiData.consistencia.variacao, 0);
  } finally {
    await app.locals.dbAdapter.close();
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
  }
});

test('POST /api/tutor/analyze com apenas a introdução devolve avaliação parcial sem nota total e sem gravar zero', async () => {
  const mock = await startMockProvider();
  const { port: mockPort } = mock.address();
  const config = getConfig({
    PORT: '0',
    DB_ENGINE: 'sqlite',
    SQLITE_PATH: ':memory:',
    AI_PROVIDER: 'local',
    AI_MODEL: 'mock-socratic',
    LOCAL_AI_BASE_URL: `http://127.0.0.1:${mockPort}/v1`
  });
  const app = createApp(config);
  const server = app.listen(0);

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;
    const intro = ESSAY.split('\n\n')[0];
    const res = await fetch(`${baseUrl}/api/tutor/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'verify',
        etapa: 'completa',
        tema: TEMA,
        essayText: intro,
        recordToSheets: false
      })
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.avaliacao_completa, false);
    assert.equal(data.etapa_efetiva, 'introducao');
    assert.equal(data.metricas_sistema.nota_total, null);
    assert.equal(data.metricas_sistema.nota_maxima, null);
    assert.equal(data.metricas_sistema.nota_c5, null);
    assert.ok(data.partes_nao_avaliadas.includes('desenvolvimento_1'));
    assert.ok(data.partes_nao_avaliadas.includes('conclusao'));
    assert.equal(data.metricas_sistema.risco_nota_zero, false);
    assert.equal(data.persistence.warning, null);
    assert.equal(data.persistence.evaluationId, null, 'avaliação parcial não grava nota zero no banco');
  } finally {
    await app.locals.dbAdapter.close();
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
  }
});

test('POST /api/tutor/analyze rejeita texto grande demais e pergunta grande demais', async () => {
  const config = getConfig({
    PORT: '0',
    DB_ENGINE: 'sqlite',
    SQLITE_PATH: ':memory:',
    AI_PROVIDER: 'local',
    LOCAL_AI_BASE_URL: 'http://127.0.0.1:9/v1'
  });
  const app = createApp(config);
  const server = app.listen(0);

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const bigEssay = await fetch(`${baseUrl}/api/tutor/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'verify', essayText: 'a'.repeat(12001) })
    });
    assert.equal(bigEssay.status, 413);

    const bigQuestion = await fetch(`${baseUrl}/api/tutor/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'chat', question: 'a'.repeat(1201) })
    });
    assert.equal(bigQuestion.status, 413);
  } finally {
    await app.locals.dbAdapter.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
