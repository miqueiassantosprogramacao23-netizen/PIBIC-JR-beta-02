const VALID_SCORES = [0, 40, 80, 120, 160, 200];

export function snapToInepScore(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  let closest = VALID_SCORES[0];
  let minDiff = Math.abs(num - closest);
  for (const score of VALID_SCORES) {
    const diff = Math.abs(num - score);
    if (diff < minDiff) {
      minDiff = diff;
      closest = score;
    }
  }
  return closest;
}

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
    ? ms.erros_categorizados.slice(0, 15).map((e) => ({
        competencia: String(e?.competencia || 'GERAL').toUpperCase(),
        codigo_erro: String(e?.codigo_erro || 'ERRO_NAO_CLASSIFICADO').toUpperCase(),
        descricao: String(e?.descricao || ''),
        gravidade: ['leve', 'media', 'grave'].includes(e?.gravidade) ? e.gravidade : 'media'
      }))
    : [];

  return {
    feedback_aluno: {
      nivel_alerta: ['excelente', 'bom', 'atencao', 'critico'].includes(fb.nivel_alerta)
        ? fb.nivel_alerta
        : 'atencao',
      elogio_pontual: String(fb.elogio_pontual || 'Bom esforço na elaboração das ideias.'),
      diagnostico_resumido: String(
        fb.diagnostico_resumido || 'Revise os critérios das 5 competências para fortalecer seu texto.'
      ),
      perguntas_socraticas: Array.isArray(fb.perguntas_socraticas) && fb.perguntas_socraticas.length > 0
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
      nota_total,
      risco_nota_zero: riscoZero,
      motivo_zero: riscoZero ? String(ms.motivo_zero || 'Risco de anulação identificado') : null,
      operadores_interparagrafos: Math.max(0, Number.parseInt(ms.operadores_interparagrafos, 10) || 0),
      elementos_c5_presentes: {
        agente: Boolean(elementos.agente),
        acao: Boolean(elementos.acao),
        meio: Boolean(elementos.meio),
        efeito: Boolean(elementos.efeito),
        detalhamento: Boolean(elementos.detalhamento)
      },
      erros_categorizados: erros
    }
  };
}
