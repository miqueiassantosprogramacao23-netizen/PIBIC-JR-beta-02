import { snapToInepScore } from './scoring.js';

export { snapToInepScore };

export function extractJsonString(rawContent) {
  let cleaned = String(rawContent || '').trim();
  // Remove blocos <think>...</think> de modelos com raciocínio embutido (ex.: Qwen3)
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  // Remove cercas markdown ```json ... ```
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  // Recorta do primeiro { até o último }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
}

function parseLevel(value) {
  if (value == null || value === '') return null;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.min(5, parsed));
}

export function parseCoachResponse(rawContent, fallback = {}) {
  let parsed = {};
  try {
    parsed = JSON.parse(extractJsonString(rawContent));
  } catch {
    parsed = {};
  }

  const cleanText = (value, max) =>
    typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
  const allowedFocus = new Set(['C1', 'C2', 'C3', 'C4', 'C5', 'GERAL']);
  const rawFocus = String(parsed.focus || fallback.focus || 'GERAL').toUpperCase();
  const focus = allowedFocus.has(rawFocus) ? rawFocus : 'GERAL';
  const rawQuestions = Array.isArray(parsed.questions)
    ? parsed.questions
        .map((question) => cleanText(question, 220))
        .filter(Boolean)
        .slice(0, 2)
    : [];
  const fallbackQuestions = Array.isArray(fallback.questions)
    ? fallback.questions.map((question) => cleanText(question, 220)).filter(Boolean).slice(0, 2)
    : [];
  const questions = rawQuestions.length
    ? rawQuestions
    : fallbackQuestions.length
      ? fallbackQuestions
      : ['O que você quer que o leitor entenda neste trecho?'];

  const lineCandidate =
    Number.parseInt(parsed.line, 10) || Number.parseInt(fallback.line, 10) || null;
  const line = Number.isFinite(lineCandidate) && lineCandidate > 0 ? lineCandidate : null;

  return {
    headline:
      cleanText(parsed.headline, 100) ||
      cleanText(fallback.headline, 100) ||
      'Vamos destravar este trecho',
    message:
      cleanText(parsed.message, 420) ||
      cleanText(fallback.message, 420) ||
      'Encontrei um ponto que pode custar pontos. Vamos olhar juntos?',
    questions,
    hint: cleanText(parsed.hint, 320) ?? cleanText(fallback.hint, 320),
    task: cleanText(parsed.task, 220) ?? cleanText(fallback.task, 220),
    focus,
    line,
    code: cleanText(parsed.code, 60) || cleanText(fallback.code, 60) || null,
    trecho: cleanText(fallback.trecho, 180) || null
  };
}

export function parseDualTutorResponse(rawContent) {
  const jsonText = extractJsonString(rawContent);
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (error) {
    throw new Error(`Resposta da IA não está em JSON válido: ${error.message}`);
  }

  const fb = parsed.feedback_aluno || {};
  const ms = parsed.metricas_sistema || {};

  const nota_c1 = snapToInepScore(ms.nota_c1);
  const nota_c2 = snapToInepScore(ms.nota_c2);
  const nota_c3 = snapToInepScore(ms.nota_c3);
  const nota_c4 = snapToInepScore(ms.nota_c4);
  const nota_c5 = snapToInepScore(ms.nota_c5);
  const riscoZero = Boolean(ms.risco_nota_zero);

  const nota_total = riscoZero ? 0 : nota_c1 + nota_c2 + nota_c3 + nota_c4 + nota_c5;

  const elementos = ms.elementos_c5_presentes || {};
  const erros = Array.isArray(ms.erros_categorizados)
    ? ms.erros_categorizados.slice(0, 15).map((e) => {
        const linhaRaw = Number.parseInt(e?.linha, 10);
        return {
          competencia: String(e?.competencia || 'GERAL').toUpperCase(),
          codigo_erro: String(e?.codigo_erro || 'ERRO_NAO_CLASSIFICADO').toUpperCase(),
          descricao: String(e?.descricao || ''),
          gravidade: ['leve', 'media', 'grave'].includes(e?.gravidade) ? e.gravidade : 'media',
          linha: Number.isFinite(linhaRaw) && linhaRaw > 0 ? linhaRaw : null,
          trecho:
            typeof e?.trecho === 'string' && e.trecho.trim() ? e.trecho.trim().slice(0, 240) : null
        };
      })
    : [];

  const mensagemTutor =
    typeof parsed.mensagem_tutor === 'string' && parsed.mensagem_tutor.trim()
      ? parsed.mensagem_tutor.trim()
      : null;

  return {
    mensagem_tutor: mensagemTutor,
    feedback_aluno: {
      nivel_alerta: ['excelente', 'bom', 'atencao', 'critico'].includes(fb.nivel_alerta)
        ? fb.nivel_alerta
        : 'atencao',
      elogio_pontual: String(fb.elogio_pontual || 'Bom esforço na elaboração das ideias.'),
      trecho_elogio:
        typeof fb.trecho_elogio === 'string' && fb.trecho_elogio.trim()
          ? fb.trecho_elogio.trim().slice(0, 240)
          : null,
      diagnostico_resumido: String(
        fb.diagnostico_resumido || 'Revise os critérios das 5 competências para fortalecer seu texto.'
      ),
      perguntas_socraticas:
        Array.isArray(fb.perguntas_socraticas) && fb.perguntas_socraticas.length > 0
          ? fb.perguntas_socraticas.slice(0, 4).map(String)
          : ['Qual é a tese central que você quer defender e quais são os dois argumentos principais?'],
      foco_prioritario: String(fb.foco_prioritario || 'GERAL').toUpperCase(),
      proximo_passo: String(fb.proximo_passo || 'Ajuste o trecho apontado e reenvie para nova análise.')
    },
    metricas_sistema: {
      nota_c1,
      nota_c2,
      nota_c3,
      nota_c4,
      nota_c5,
      nivel_c1: parseLevel(ms.nivel_c1),
      nivel_c2: parseLevel(ms.nivel_c2),
      nivel_c3: parseLevel(ms.nivel_c3),
      nivel_c4: parseLevel(ms.nivel_c4),
      nivel_c5: parseLevel(ms.nivel_c5),
      nota_total,
      risco_nota_zero: riscoZero,
      motivo_zero: riscoZero ? String(ms.motivo_zero || 'Risco de anulação identificado') : null,
      direitos_humanos_violados: Boolean(ms.direitos_humanos_violados),
      operadores_interparagrafos: Math.max(0, Number.parseInt(ms.operadores_interparagrafos, 10) || 0),
      fuga_tema: Boolean(ms.fuga_tema),
      elementos_c5_presentes: {
        agente: Boolean(elementos.agente),
        acao: Boolean(elementos.acao),
        meio: Boolean(elementos.meio),
        efeito: Boolean(elementos.efeito),
        detalhamento: Boolean(elementos.detalhamento)
      },
      erros_categorizados: erros
    },
    auditoria: parsed.auditoria || null
  };
}
