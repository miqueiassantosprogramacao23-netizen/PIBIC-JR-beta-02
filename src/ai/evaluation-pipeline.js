import { validateEvidence, validatePraise } from './evidence-validator.js';
import {
  COMPETENCY_KEYS,
  STAGE_APPLICABILITY,
  confidenceRange,
  computeTotals,
  deriveCompetencyScores
} from './scoring.js';
import { detectZeroRisk } from './zero-rules.js';
import { getConectivos } from './knowledge-loader.js';
import {
  analyzeCohesion,
  countWords,
  estimateLines,
  splitParagraphs,
  truncate
} from './text-utils.js';

const COMPETENCE_PARAGRAPH = { c1: 0, c2: 0, c3: 1, c4: 1, c5: -1 };
const COMPETENCE_SEVERITY = { c1: 'C1', c2: 'C2', c3: 'C3', c4: 'C4', c5: 'C5' };

const INTERPARAGRAPH_OPENERS = [
  ...new Set(
    Object.values(getConectivos().interparagrafos || {})
      .flat()
      .map((opener) => String(opener || '').trim())
      .filter(Boolean)
      .concat([
        'Dessa forma',
        'Desse modo',
        'Assim',
        'Por conseguinte',
        'Nesse contexto',
        'Diante disso',
        'Além disso',
        'Portanto',
        'Logo',
        'Entretanto',
        'Todavia',
        'Contudo',
        'Porém',
        'Em contrapartida',
        'Outrossim',
        'Ademais',
        'Primeiramente',
        'Em primeiro lugar'
      ])
  )
];

function paragraphFor(paragraphs, key) {
  if (paragraphs.length === 0) return null;
  const index = COMPETENCE_PARAGRAPH[key] ?? 0;
  return index < 0 ? paragraphs[paragraphs.length - 1] : paragraphs[index] || paragraphs[0];
}

function quoteFromParagraph(paragraph, essayText) {
  const source = paragraph?.text || String(essayText || '').trim();
  if (!source) return null;
  const firstSentence = source.split(/(?<=[.!?])\s+/)[0] || source;
  const quote = truncate(firstSentence, 120);
  return quote.length >= 3 ? quote : null;
}

function severityForScore(points) {
  if (points < 80) return 'grave';
  if (points < 160) return 'media';
  return 'leve';
}

/**
 * Uma única fonte de verdade: se uma competência perdeu pontos, precisa existir
 * um apontamento correspondente. Caso contrário o painel mostraria "nenhum erro"
 * ao lado de uma nota menor que 200.
 */
function synthesizeMissingErrors({ scores, errors, paragraphs, essayText }) {
  const present = new Set(errors.map((error) => String(error.competencia || '').toUpperCase()));
  const synthetic = [];

  for (const key of COMPETENCY_KEYS) {
    const entry = scores[key];
    if (!entry?.aplicavel) continue;
    if (Number(entry.nota) >= 200) continue;
    const competency = COMPETENCE_SEVERITY[key];
    if (present.has(competency)) continue;

    const quote = quoteFromParagraph(paragraphFor(paragraphs, key), essayText);
    if (!quote) continue;

    synthetic.push({
      competencia: competency,
      codigo_erro: `PONTUACAO_${competency}`,
      descricao: `${competency} ficou em ${entry.nota}/200. Revise o trecho citado para recuperar os pontos perdidos.`,
      gravidade: severityForScore(Number(entry.nota)),
      linha: null,
      trecho: quote,
      origem: 'sistema'
    });
  }

  return synthetic;
}

function buildPraise(feedback, essayText) {
  const elogio = String(feedback?.elogio_pontual || '').trim();
  const trecho = feedback?.trecho_elogio;
  const matched = validatePraise(trecho, essayText);

  if (matched) {
    return {
      texto: elogio || 'Acerto identificado no texto.',
      trecho: matched.literal,
      linha: matched.line,
      verificado: true
    };
  }

  if (!elogio) return { texto: null, trecho: null, linha: null, verificado: false };

  // Sem citação verificável, o elogio não pode afirmar algo específico sobre o texto.
  return {
    texto: elogio,
    trecho: null,
    linha: null,
    verificado: false
  };
}

/**
 * Executa o pós-processamento determinístico de uma avaliação:
 * evidências → regras de zero → notas → consistência → confiança.
 */
export function runEvaluationPipeline({
  parsed,
  essayText = '',
  tema = '',
  etapa = 'completa',
  motivators = [],
  mode = 'verify',
  promptVersion = 'desconhecida',
  matrizVersion = 'desconhecida',
  provider = null,
  model = null
} = {}) {
  const metricas = parsed?.metricas_sistema || {};
  const feedback = parsed?.feedback_aluno || {};

  // Chat, aula e tempo real não recebem nota nem apontamentos sintéticos.
  // A nota que o modelo eventualmente invente é descartada para não vazar para a interface.
  if (mode !== 'verify') {
    const evidence = validateEvidence(metricas.erros_categorizados, essayText);
    return {
      ...parsed,
      feedback_aluno: {
        ...feedback,
        perguntas_socraticas: (Array.isArray(feedback.perguntas_socraticas)
          ? feedback.perguntas_socraticas
          : []
        )
          .map((question) => String(question || '').trim())
          .filter(Boolean)
          .slice(0, 3)
      },
      metricas_sistema: {
        operadores_interparagrafos:
          Number.parseInt(metricas.operadores_interparagrafos, 10) || 0,
        elementos_c5_presentes: metricas.elementos_c5_presentes || {},
        erros_categorizados: evidence.erros
      },
      auditoria: {
        prompt_version: promptVersion,
        matriz_version: matrizVersion,
        provider,
        model,
        modo: mode,
        evidencias: evidence.resumo
      }
    };
  }

  const paragraphs = splitParagraphs(essayText);

  // Contagem determinística de operadores interparágrafos (C4). O modelo pode
  // acertar conectivos fora da lista, então usamos o maior valor entre os dois.
  const coesao = analyzeCohesion(paragraphs, INTERPARAGRAPH_OPENERS);
  const detectedOperators = coesao.usados.length;
  const modelOperators = Math.max(0, Number.parseInt(metricas.operadores_interparagrafos, 10) || 0);
  const operadores = Math.max(detectedOperators, modelOperators);

  const zero = detectZeroRisk({ essayText, tema, motivators, etapa });
  const modelRisk = Boolean(metricas.risco_nota_zero);
  const modelReason = String(metricas.motivo_zero || '').trim();

  // A decisão de nota zero é sempre do código. O modelo pode sinalizar, mas o
  // sinal vira alerta auditável — nunca uma anulação sem motivo verificável.
  const risk = zero.risco_nota_zero;

  const alertas = [...zero.motivos];
  if (modelRisk) {
    alertas.push({
      codigo: modelReason ? 'RISCO_MODELO_NAO_CONFIRMADO' : 'RISCO_NAO_FUNDAMENTADO',
      mensagem: modelReason
        ? `O tutor sugeriu risco de nota zero (“${modelReason}”), mas as regras automáticas não confirmaram. Trate como alerta, não como anulação.`
        : 'O modelo sinalizou risco de nota zero sem apresentar motivo. O risco foi desconsiderado.',
      zera: false,
      gravidade: modelReason ? 'alta' : 'media'
    });
  }

  const mergedMetricas = {
    ...metricas,
    risco_nota_zero: risk,
    motivo_zero: zero.motivo_zero,
    direitos_humanos_violados: zero.direitos_humanos_violados,
    fuga_tema: zero.motivos.some((motivo) => motivo.codigo === 'FUGA_TEMA'),
    elementos_c5_presentes: metricas.elementos_c5_presentes || {},
    operadores_interparagrafos: operadores
  };

  const evidence = validateEvidence(metricas.erros_categorizados, essayText);
  const applicability = STAGE_APPLICABILITY[etapa] || STAGE_APPLICABILITY.completa;
  const errosAplicaveis = evidence.erros.filter(
    (error) => applicability[String(error.competencia || '').toLowerCase()] !== 'na'
  );
  const ignoradosPorEtapa = evidence.erros.length - errosAplicaveis.length;
  const scores = deriveCompetencyScores({
    metricas: mergedMetricas,
    etapa,
    errors: errosAplicaveis,
    direitosHumanosViolados: zero.direitos_humanos_violados
  });

  const synthetic = risk ? [] : synthesizeMissingErrors({
    scores,
    errors: errosAplicaveis,
    paragraphs,
    essayText
  });

  // Revalida os sintéticos para garantir que também tragam citação literal.
  const syntheticEvidence = validateEvidence(synthetic, essayText).erros;
  const erros = [...errosAplicaveis, ...syntheticEvidence];
  const totals = computeTotals(scores);
  const words = countWords(essayText);
  const lines = estimateLines(essayText);
  const confidence = confidenceRange(totals.total, totals.maximo, {
    words,
    evidenceCount: erros.length,
    risk
  });

  const praise = buildPraise(feedback, essayText);
  const perguntas = (Array.isArray(feedback.perguntas_socraticas) ? feedback.perguntas_socraticas : [])
    .map((question) => String(question || '').trim())
    .filter(Boolean)
    .slice(0, 3);

  return {
    mensagem_tutor: parsed?.mensagem_tutor || null,
    feedback_aluno: {
      ...feedback,
      nivel_alerta: risk ? 'critico' : feedback.nivel_alerta,
      elogio_pontual: praise.texto,
      acerto_verificado: praise.verificado,
      trecho_acerto: praise.trecho,
      linha_acerto: praise.linha,
      perguntas_socraticas: perguntas,
      foco_prioritario: feedback.foco_prioritario || 'GERAL',
      proximo_passo: feedback.proximo_passo || 'Revise o trecho apontado e reenvie para nova análise.'
    },
    metricas_sistema: {
      nota_c1: scores.c1.nota,
      nota_c2: scores.c2.nota,
      nota_c3: scores.c3.nota,
      nota_c4: scores.c4.nota,
      nota_c5: scores.c5.nota,
      nivel_c1: scores.c1.nivel,
      nivel_c2: scores.c2.nivel,
      nivel_c3: scores.c3.nivel,
      nivel_c4: scores.c4.nivel,
      nivel_c5: scores.c5.nivel,
      nota_total: risk ? 0 : totals.total,
      nota_maxima: totals.maximo,
      aplicabilidade: Object.fromEntries(
        COMPETENCY_KEYS.map((key) => [key, scores[key].aplicabilidade])
      ),
      competencias_nao_aplicaveis: totals.naoAplicaveis,
      competencias_travadas: Object.fromEntries(
        COMPETENCY_KEYS.filter((key) => scores[key].travada_por).map((key) => [key, scores[key].travada_por])
      ),
      risco_nota_zero: risk,
      motivo_zero: risk ? mergedMetricas.motivo_zero || 'Regra de anulação identificada' : null,
      motivos_nota_zero: alertas,
      direitos_humanos_violados: zero.direitos_humanos_violados,
      prompt_injection: zero.prompt_injection,
      operadores_interparagrafos: operadores,
      coesao,
      elementos_c5_presentes: mergedMetricas.elementos_c5_presentes,
      erros_categorizados: erros,
      confianca: confidence.confianca,
      faixa_nota: confidence.faixa,
      margem_nota: confidence.margem,
      palavras: words,
      linhas_estimadas: lines
    },
    auditoria: {
      prompt_version: promptVersion,
      matriz_version: matrizVersion,
      provider,
      model,
      evidencias: { ...evidence.resumo, ignorados_por_etapa: ignoradosPorEtapa },
      erros_sintetizados: syntheticEvidence.length,
      risco_zero: {
        decidido_por: risk ? 'codigo' : 'nenhum',
        sinal_do_modelo: modelRisk,
        motivos: alertas.map((motivo) => motivo.codigo)
      }
    }
  };
}
