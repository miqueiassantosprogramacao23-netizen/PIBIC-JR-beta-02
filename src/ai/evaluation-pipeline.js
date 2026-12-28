import { validateEvidence, validatePraise } from './evidence-validator.js';
import {
  COMPETENCY_KEYS,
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
  normalizeLoose,
  splitParagraphs,
  truncate
} from './text-utils.js';
import {
  PART_LABELS,
  filterAnsweredQuestions,
  resolveEvaluationScope
} from './text-scope.js';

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

const GENERIC_FEEDBACK_RE =
  /(revise\s+(o\s+)?trecho(\s+(citado|apontado))?|ajuste\s+(o\s+)?trecho(\s+(citado|apontado))?|corrija\s+(o\s+)?trecho(\s+(citado|apontado))?|revise\s+os\s+crit[ée]rios|verifique\s+o\s+trecho|apontamento\s+do\s+tutor|reenvie\s+para\s+nova\s+an[áa]lise)/i;

const CODE_REASON_RULES = [
  [/INFORMALIDADE/, 'Há um marcador de informalidade que fere a norma culta.'],
  [/PRIMEIRA_PESSOA/, 'O uso de 1ª pessoa quebra a impessoalidade exigida na dissertação.'],
  [/PERIODO_LONGO/, 'O período é longo demais e compromete a clareza.'],
  [/REPETICAO/, 'Há repetição de palavra que prejudica a variedade lexical.'],
  [/CONECTIVO_REPETIDO/, 'O conectivo aparece repetido e enfraquece a coesão.'],
  [/SEM_OPERADOR|CONECTIVO/, 'A articulação do parágrafo com o anterior não está explícita.'],
  [/C5.*AGENTE|AGENTE.*C5/, 'A proposta não nomeia quem executa a ação.'],
  [/C5.*ACAO|ACAO.*C5/, 'A proposta não explicita qual ação será feita.'],
  [/C5.*MEIO|MEIO.*C5/, 'A proposta não indica por meio de quê a ação acontece.'],
  [/C5.*EFEITO|EFEITO.*C5/, 'A proposta não diz qual efeito ou finalidade deve produzir.'],
  [/C5.*DETALH|DETALH.*C5/, 'A proposta não traz um detalhe que a torne verificável.'],
  [/SEM_TESE|TESE/, 'O trecho não deixa clara a tese que deveria orientar o texto.'],
  [/REPERTORIO_DE_BOLSO|REPERTORIO.*BOLSO/, 'A referência aparece solta, sem explicar o que revela sobre o problema.'],
  [/SEM_REPERTORIO/, 'O trecho não apresenta repertório sociocultural que sustente o argumento.'],
  [/REPERTORIO/, 'O repertório citado não se conecta de forma produtiva ao argumento.'],
  [/FUGA_TEMA/, 'O trecho não retoma o recorte do tema proposto.'],
  [/PARAGRAFO_CURTO/, 'O parágrafo desenvolve pouco a ideia.'],
  [/ESTRUTURA/, 'O texto ainda não organiza os blocos esperados do gênero.'],
  [/C1|NORMA|GRAMAT|ORTOGRAF|CONCORD|REGENC|PONTUAC/, 'Há um desvio de norma culta no trecho.'],
  [/C2|TEMA|ARGUMENT/, 'O argumento não fica claramente ligado ao tema ou à tese.'],
  [/C3|PROJETO|PROGRESSAO/, 'O trecho não avança a progressão argumentativa esperada.'],
  [/C4|COESAO/, 'A ligação entre as ideias não está explícita.']
];

const CODE_ACTION_RULES = [
  [/INFORMALIDADE/, (quote) => `Reescreva ${quote} sem o marcador de informalidade, mantendo o sentido.`],
  [/PRIMEIRA_PESSOA/, (quote) => `Reescreva ${quote} de forma impessoal, sem “eu” ou “nós”.`],
  [/PERIODO_LONGO/, (quote) => `Divida o período de ${quote} em frases menores.`],
  [/REPETICAO/, (quote) => `Substitua a repetição em ${quote} por um sinônimo ou retomada pronominal.`],
  [/CONECTIVO_REPETIDO/, (quote) => `Troque o conectivo de ${quote} por outro que expresse a relação correta.`],
  [/SEM_OPERADOR|SEM_CONECTIVO/, (quote) => `Reescreva a abertura de ${quote} com um operador que explicite a relação com o parágrafo anterior.`],
  [/C5.*AGENTE|AGENTE.*C5/, (quote) => `Nomeie quem executa a proposta em ${quote}.`],
  [/C5.*ACAO|ACAO.*C5/, (quote) => `Explicite a ação concreta em ${quote}.`],
  [/C5.*MEIO|MEIO.*C5/, (quote) => `Acrescente em ${quote} um meio concreto que responda “como?” (por exemplo, “por meio de...”).`],
  [/C5.*EFEITO|EFEITO.*C5/, (quote) => `Diga em ${quote} para quê a ação serve, com um efeito concreto.`],
  [/C5.*DETALH|DETALH.*C5/, (quote) => `Acrescente em ${quote} um detalhe verificável (público, prazo ou parceria).`],
  [/SEM_TESE|TESE/, () => 'Reescreva a última frase da introdução como uma tese com posição e dois eixos.'],
  [/SEM_REPERTORIO/, () => 'Acrescente um repertório legitimado que dialogue com a tese e explique o que ele revela.'],
  [/REPERTORIO_DE_BOLSO|REPERTORIO.*BOLSO/, (quote) => `Explique o que a referência em ${quote} revela sobre o problema, em vez de só citá-la.`],
  [/FUGA_TEMA/, (quote) => `Retome explicitamente o recorte do tema em ${quote}.`]
];

const PART_NEXT_INSTRUCTIONS = {
  introducao: 'Escreva a introdução com repertório, contextualização e tese.',
  desenvolvimento_1: 'Escreva o Desenvolvimento 1 retomando a tese já apresentada.',
  desenvolvimento_2: 'Escreva o Desenvolvimento 2 com um argumento diferente do primeiro.',
  conclusao: 'Escreva a conclusão com a proposta de intervenção (agente, ação, meio, efeito e detalhamento).'
};

export function isGenericFeedback(text) {
  const value = String(text || '').trim();
  return !value || GENERIC_FEEDBACK_RE.test(value);
}

function ensureSentence(text) {
  const value = String(text || '').trim();
  if (!value) return '';
  return /[.!?…]$/.test(value) ? value : `${value}.`;
}

function lowerFirst(text) {
  const value = String(text || '').trim();
  if (!value) return '';
  return value.charAt(0).toLowerCase() + value.slice(1);
}

function reasonForError(error) {
  const raw = String(error?.descricao || '').trim();
  if (raw && !isGenericFeedback(raw) && raw.length >= 8) return ensureSentence(raw);
  const code = String(error?.codigo_erro || '').toUpperCase();
  const competency = String(error?.competencia || '').toUpperCase();
  const matched = CODE_REASON_RULES.find(([pattern]) => pattern.test(code));
  if (matched) return matched[1];
  if (['C1', 'C2', 'C3', 'C4', 'C5'].includes(competency)) {
    return `O trecho não atende ao critério ${competency}.`;
  }
  return 'O trecho foi marcado como problema, mas não há uma explicação padronizada.';
}

function sanitizeErrors(errors) {
  return (Array.isArray(errors) ? errors : []).map((error) => ({
    ...error,
    descricao: reasonForError(error)
  }));
}

function priorityRank(error) {
  if (error?.gravidade === 'grave') return 0;
  if (error?.gravidade === 'leve') return 2;
  return 1;
}

function prioritizeErrors(errors) {
  return (Array.isArray(errors) ? errors : [])
    .map((error, index) => ({ error, index }))
    .sort((a, b) => priorityRank(a.error) - priorityRank(b.error) || a.index - b.index)
    .map(({ error }) => error);
}

function nextStepForError(error) {
  const snippet = truncate(error.trecho || '', 70);
  const quote = snippet ? `“${snippet}”` : `na linha ${error.linha || '?'}`;
  const code = String(error.codigo_erro || '').toUpperCase();
  const matched = CODE_ACTION_RULES.find(([pattern]) => pattern.test(code));
  if (matched) return matched[1](quote);
  const reason = lowerFirst(reasonForError(error));
  return `Corrija o problema em ${quote}${error.linha ? ` (linha ${error.linha})` : ''}: ${reason}`;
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

function buildStudentFeedback({ feedback, errors, praise, risk, zero, scope }) {
  const existing = feedback || {};
  const prioritized = prioritizeErrors(errors);
  const top = prioritized[0] || null;
  const second = prioritized[1] || null;

  let diagnostico = String(existing.diagnostico_resumido || '').trim();
  if (risk) {
    diagnostico = `Risco de nota zero: ${zero.motivo_zero || 'regra de anulação identificada'}.`;
  } else if (top) {
    const topQuote = truncate(top.trecho || '', 100);
    const existingIsSpecific =
      diagnostico &&
      !isGenericFeedback(diagnostico) &&
      topQuote &&
      normalizeLoose(diagnostico).includes(normalizeLoose(topQuote));
    if (!existingIsSpecific) {
      const parts = [
        `No trecho “${topQuote}” (linha ${top.linha}), ${lowerFirst(reasonForError(top))}`
      ];
      if (second) {
        parts.push(
          `Em “${truncate(second.trecho || '', 80)}” (linha ${second.linha}), ${lowerFirst(
            reasonForError(second)
          )}`
        );
      } else if (prioritized.length > 2) {
        parts.push(`Há mais ${prioritized.length - 2} apontamento(s) no painel Problemas.`);
      }
      diagnostico = parts.join(' ');
    }
  } else {
    diagnostico = scope.complete
      ? 'Não encontrei problemas no texto avaliado: o parágrafo está bom.'
      : 'Não encontrei problemas no trecho avaliado: o parágrafo está bom.';
    if (!scope.complete && scope.missingParts.length > 0) {
      diagnostico += ' Os blocos que faltam ainda não foram avaliados.';
    }
  }

  let proximo = String(existing.proximo_passo || '').trim();
  if (risk) {
    proximo = `Resolva o motivo da anulação: ${zero.motivo_zero || 'regra de anulação identificada'}.`;
  } else if (top) {
    // O próximo passo nasce do apontamento real priorizado, para não pedir
    // ajuste em bloco/competência que não foi avaliado nesta rodada.
    proximo = nextStepForError(top);
  } else if (scope.missingParts.length > 0) {
    const nextPart = scope.missingParts[0];
    proximo = `Próximo bloco: ${PART_LABELS[nextPart] || nextPart}. ${
      PART_NEXT_INSTRUCTIONS[nextPart] || 'Avance para o bloco seguinte.'
    }`;
  } else {
    proximo =
      'Siga para a revisão final: confira se cada parágrafo mantém a tese e se a conclusão retoma a discussão.';
  }

  let foco = String(existing.foco_prioritario || 'GERAL').toUpperCase();
  if (top && ['C1', 'C2', 'C3', 'C4', 'C5'].includes(top.competencia)) {
    foco = top.competencia;
  } else if (!top) {
    if (scope.missingParts[0] === 'conclusao') foco = 'C5';
    else if (scope.missingParts.length > 0) foco = 'C3';
    else foco = 'GERAL';
  }

  let nivel = existing.nivel_alerta;
  if (risk) {
    nivel = 'critico';
  } else if (top) {
    if (!['excelente', 'bom', 'atencao', 'critico'].includes(nivel) || nivel === 'excelente') {
      nivel = top.gravidade === 'grave' ? 'critico' : 'atencao';
    }
  } else {
    nivel = 'bom';
  }

  let elogio = praise?.texto || null;
  if (!top && !risk && !praise?.verificado) {
    elogio = 'O trecho avaliado está bom, sem problemas que justifiquem apontamento.';
  }

  const perguntas = filterAnsweredQuestions(existing.perguntas_socraticas, scope.context.source, {
    errors: prioritized,
    limit: 3,
    scope
  });

  return {
    nivel_alerta: nivel,
    diagnostico_resumido: diagnostico,
    proximo_passo: proximo,
    foco_prioritario: foco,
    elogio_pontual: elogio,
    perguntas_socraticas: perguntas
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
  model = null,
  scope: providedScope = null
} = {}) {
  const metricas = parsed?.metricas_sistema || {};
  const feedback = parsed?.feedback_aluno || {};
  const scope =
    providedScope || resolveEvaluationScope({ essayText, etapa });

  // Chat, aula e tempo real não recebem nota nem apontamentos sintéticos.
  // A nota que o modelo eventualmente invente é descartada para não vazar para a interface.
  if (mode !== 'verify') {
    const evidence = validateEvidence(metricas.erros_categorizados, essayText);
    const erros = sanitizeErrors(evidence.erros);
    const cleanedFeedback = {
      ...feedback,
      perguntas_socraticas: filterAnsweredQuestions(
        Array.isArray(feedback.perguntas_socraticas) ? feedback.perguntas_socraticas : [],
        essayText,
        { errors: erros, limit: 3, scope }
      ),
      diagnostico_resumido: isGenericFeedback(feedback.diagnostico_resumido)
        ? ''
        : feedback.diagnostico_resumido,
      proximo_passo: isGenericFeedback(feedback.proximo_passo) ? '' : feedback.proximo_passo
    };
    return {
      ...parsed,
      feedback_aluno: cleanedFeedback,
      metricas_sistema: {
        operadores_interparagrafos:
          Number.parseInt(metricas.operadores_interparagrafos, 10) || 0,
        elementos_c5_presentes: metricas.elementos_c5_presentes || {},
        erros_categorizados: erros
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

  const zero = detectZeroRisk({ essayText, tema, motivators, etapa, scope });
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
  const errosAplicaveisBase = evidence.erros.filter(
    (error) => scope.applicability[String(error.competencia || '').toLowerCase()] !== 'na'
  );
  const ignoradosPorEtapa = evidence.erros.length - errosAplicaveisBase.length;
  const scores = deriveCompetencyScores({
    metricas: mergedMetricas,
    etapa: scope.effectiveStage,
    errors: errosAplicaveisBase,
    direitosHumanosViolados: zero.direitos_humanos_violados,
    applicability: scope.applicability
  });

  // Nunca cria erros sintéticos: só permanecem apontamentos com trecho literal
  // validado e motivo explicado. Se não houver erro real, o feedback diz isso.
  const erros = sanitizeErrors(errosAplicaveisBase);
  const totals = computeTotals(scores);
  const words = countWords(essayText);
  const lines = estimateLines(essayText);
  const confidence = confidenceRange(totals.total, totals.maximo, {
    words,
    evidenceCount: erros.length,
    risk
  });

  const praise = buildPraise(feedback, essayText);
  const studentFeedback = buildStudentFeedback({
    feedback,
    errors: erros,
    praise,
    risk,
    zero,
    scope
  });

  const totalAvaliado = totals.total;
  const notaTotal = scope.complete ? (risk ? 0 : totalAvaliado) : null;
  const notaMaxima = scope.complete ? totals.maximo : null;

  return {
    mensagem_tutor: parsed?.mensagem_tutor || null,
    feedback_aluno: {
      ...feedback,
      ...studentFeedback,
      acerto_verificado: praise.verificado,
      trecho_acerto: praise.trecho,
      linha_acerto: praise.linha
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
      nota_total: notaTotal,
      nota_maxima: notaMaxima,
      avaliacao_completa: scope.complete,
      etapa_solicitada: scope.requestedStage,
      etapa_efetiva: scope.effectiveStage,
      partes_nao_avaliadas: scope.missingParts,
      aplicabilidade: Object.fromEntries(
        COMPETENCY_KEYS.map((key) => [key, scores[key].aplicabilidade])
      ),
      competencias_nao_aplicaveis: totals.naoAplicaveis,
      competencias_parciais: totals.parciais,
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
      faixa_nota: scope.complete ? confidence.faixa : null,
      margem_nota: scope.complete ? confidence.margem : null,
      palavras: words,
      linhas_estimadas: lines
    },
    auditoria: {
      prompt_version: promptVersion,
      matriz_version: matrizVersion,
      provider,
      model,
      evidencias: { ...evidence.resumo, ignorados_por_etapa: ignoradosPorEtapa },
      erros_sintetizados: 0,
      escopo: {
        solicitada: scope.requestedStage,
        efetiva: scope.effectiveStage,
        completa: scope.complete,
        partes_nao_avaliadas: scope.missingParts
      },
      risco_zero: {
        decidido_por: risk ? 'codigo' : 'nenhum',
        sinal_do_modelo: modelRisk,
        motivos: alertas.map((motivo) => motivo.codigo)
      }
    }
  };
}
