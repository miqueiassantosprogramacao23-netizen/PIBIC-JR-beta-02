import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDualTutorResponse, snapToInepScore, extractJsonString } from '../src/ai/response-parser.js';
import { buildSystemPrompt } from '../src/ai/prompt-builder.js';

test('snapToInepScore ajusta qualquer nota para os degraus oficiais do INEP', () => {
  assert.equal(snapToInepScore(195), 200);
  assert.equal(snapToInepScore(150), 160);
  assert.equal(snapToInepScore(125), 120);
  assert.equal(snapToInepScore(0), 0);
  assert.equal(snapToInepScore('invalido'), 0);
});

test('extractJsonString remove blocos <think> e cercas markdown', () => {
  const raw = `<think>Analisando competência 5...</think>\n\`\`\`json\n{"ok": true}\n\`\`\``;
  assert.equal(extractJsonString(raw), '{"ok": true}');
});

test('parseDualTutorResponse normaliza placar C1-C5 e recalcula nota_total', () => {
  const raw = JSON.stringify({
    feedback_aluno: {
      nivel_alerta: 'bom',
      elogio_pontual: 'Tese bem delimitada.',
      diagnostico_resumido: 'Falta detalhamento na C5.',
      perguntas_socraticas: ['Quem vai executar a ação e por qual meio?'],
      foco_prioritario: 'C5',
      proximo_passo: 'Adicione um detalhamento entre travessões.'
    },
    metricas_sistema: {
      nota_c1: 160,
      nota_c2: 200,
      nota_c3: 160,
      nota_c4: 200,
      nota_c5: 155,
      nota_total: 999,
      risco_nota_zero: false,
      operadores_interparagrafos: 2,
      elementos_c5_presentes: {
        agente: true,
        acao: true,
        meio: true,
        efeito: true,
        detalhamento: false
      },
      erros_categorizados: [
        {
          competencia: 'C5',
          codigo_erro: 'C5_AUSENCIA_DETALHAMENTO',
          descricao: 'Nenhum elemento da proposta foi detalhado.',
          gravidade: 'media'
        }
      ]
    }
  });

  const parsed = parseDualTutorResponse(raw);
  assert.equal(parsed.metricas_sistema.nota_c5, 160);
  assert.equal(parsed.metricas_sistema.nota_total, 880);
  assert.equal(parsed.metricas_sistema.elementos_c5_presentes.detalhamento, false);
  assert.equal(parsed.feedback_aluno.perguntas_socraticas.length, 1);
});

test('parseDualTutorResponse zera nota_total quando risco_nota_zero é true', () => {
  const raw = JSON.stringify({
    feedback_aluno: { nivel_alerta: 'critico' },
    metricas_sistema: {
      nota_c1: 120,
      nota_c2: 0,
      nota_c3: 0,
      nota_c4: 80,
      nota_c5: 0,
      risco_nota_zero: true,
      motivo_zero: 'Fuga total ao tema'
    }
  });
  const parsed = parseDualTutorResponse(raw);
  assert.equal(parsed.metricas_sistema.nota_total, 0);
  assert.equal(parsed.metricas_sistema.motivo_zero, 'Fuga total ao tema');
});

test('buildSystemPrompt permanece compacto para caber nos 8.000 TPM do tier gratuito Groq', () => {
  const prompt = buildSystemPrompt({
    etapa: 'conclusao',
    tema: 'Desafios para a valorização da herança africana no Brasil'
  });
  // ~4 chars/token -> 3000 chars ~ 750 tokens (muito abaixo de 8.000 TPM)
  assert.ok(prompt.length < 3500, `Prompt muito longo (${prompt.length} chars)`);
  assert.match(prompt, /NUNCA escreva, reescreva ou complete/i);
});
