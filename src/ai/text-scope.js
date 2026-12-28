import { countWords, normalizeForMatch, splitParagraphBlocks, truncate } from './text-utils.js';

const VALID_STAGES = new Set(['introducao', 'desenvolvimento', 'conclusao', 'completa']);

const THESIS_MARKERS = [
  'e necessario',
  'e fundamental',
  'e imprescindivel',
  'e urgente',
  'deve ser',
  'devem ser',
  'precisa ser',
  'precisam ser',
  'defendo',
  'defende-se',
  'argumento que',
  'e preciso',
  'faz-se necessario',
  'torna-se necessario',
  'configura-se como',
  'constitui'
];

const REPERTOIRE_PATTERNS = [
  /\blei\s+(n[ºo°.]?\s*)?\d/i,
  /\bartigo\s+\d+/i,
  /\bconstitui[cç][aã]o\b/i,
  /\bsegundo\s+(o|a|os|as)?\s*[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/,
  /\bde acordo com\s+(o|a|os|as)?\s*[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/,
  /\bconforme\s+(o|a|os|as)?\s*[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/,
  /\b(segundo|conforme|aponta|defende|afirma)\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-zà-ÿ]+\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-zà-ÿ]+/,
  /\b(IBGE|IPEA|OMS|ONU|UNESCO|MEC|SUS|INEP)\b/,
  /\b\d{1,3}([.,]\d+)?\s*%/,
  /\b(s[ée]culo|d[ée]cada)\s+[XVI0-9]/i,
  /\b(obra|livro|filme|document[áa]rio|pesquisa|estudo|dados)\b/i
];

const PROPOSAL_PATTERNS = {
  agente:
    /\b(governo|estado|poder p[úu]blico|minist[ée]rio|mec|sus|escola|escolas|m[íi]dia|imprensa|ong|ongs|sociedade civil|prefeitura|congresso|senado|justi[çc]a|fam[íi]lia)\b/i,
  acao:
    /\b(criar|crie|ampliar|amplie|investir|invista|promover|promova|implementar|implemente|desenvolver|desenvolva|garantir|garanta|fiscalizar|fiscalize|destinar|destine|construir|construa|oferecer|ofere[çc]a|campanha|campanhas|programa|programas|pol[íi]tica|pol[íi]ticas|a[çc][ãa]o|a[çc][õo]es|projeto|projetos)\b/i,
  meio:
    /\b(por meio de|por meio da|mediante|atrav[ée]s de|por interm[ée]dio de|via|com o uso de|utilizando|com base em|a partir de)\b/i,
  efeito:
    /\b(a fim de|para que|com o objetivo de|de modo a|visando|para garantir|para reduzir|para combater|para ampliar|para promover|para assegurar)\b/i,
  detalhamento: /(como|tais como|por exemplo|incluindo|especialmente|sobretudo|—|–|\(|\))/i
};

const CONCLUSION_OPENER_RE =
  /^(portanto|dessa forma|desse modo|diante do exposto|em suma|logo|conclui-se|infere-se|depreende-se|assim,|por fim|em conclus[ãa]o)\b/;

const PART_ORDER = ['introducao', 'desenvolvimento_1', 'desenvolvimento_2', 'conclusao'];

export const PART_LABELS = Object.freeze({
  introducao: 'Introdução',
  desenvolvimento_1: 'Desenvolvimento 1',
  desenvolvimento_2: 'Desenvolvimento 2',
  conclusao: 'Conclusão'
});

export function detectThesis(text) {
  const normalized = normalizeForMatch(text);
  if (!normalized) return false;
  return THESIS_MARKERS.some((marker) => normalized.includes(marker));
}

export function detectRepertoire(text) {
  const source = String(text || '');
  if (!source.trim()) return false;
  return REPERTOIRE_PATTERNS.some((pattern) => pattern.test(source));
}

export function detectProposalElements(text) {
  const source = String(text || '');
  return Object.fromEntries(
    Object.entries(PROPOSAL_PATTERNS).map(([key, pattern]) => [key, pattern.test(source)])
  );
}

function looksLikeConclusion(text, proposal = null) {
  const normalized = normalizeForMatch(text);
  if (!normalized) return false;
  if (CONCLUSION_OPENER_RE.test(normalized)) return true;
  const elements = proposal || detectProposalElements(text);
  return Boolean(elements.agente && elements.acao && elements.meio && (elements.efeito || elements.detalhamento));
}

/**
 * Contexto determinístico do texto usado para perguntas e coerência do tutor.
 */
export function analyzeTextContext(essayText = '') {
  const source = String(essayText || '');
  const blocks = splitParagraphBlocks(source);
  const introText = blocks[0] || '';
  const lastText = blocks[blocks.length - 1] || '';
  const hasThesis = Boolean(introText) && detectThesis(introText);
  const hasRepertoire = blocks.some((block) => detectRepertoire(block));
  const proposal = detectProposalElements(blocks.length >= 2 ? lastText : '');
  const hasConclusion = blocks.length >= 2 && Boolean(lastText) && looksLikeConclusion(lastText, proposal);
  return {
    source,
    blocks,
    blockCount: blocks.length,
    words: countWords(source),
    hasThesis,
    hasRepertoire,
    hasConclusion,
    proposal
  };
}

function missingPartsFor(stage) {
  if (stage === 'introducao') return ['desenvolvimento_1', 'desenvolvimento_2', 'conclusao'];
  if (stage === 'desenvolvimento') return ['introducao', 'conclusao'];
  if (stage === 'conclusao') return ['introducao', 'desenvolvimento_1', 'desenvolvimento_2'];
  return [];
}

function partialApplicability(c5Applicable) {
  return {
    c1: 'parcial',
    c2: 'parcial',
    c3: 'parcial',
    c4: 'parcial',
    c5: c5Applicable ? 'total' : 'na'
  };
}

/**
 * Resolve o escopo real da avaliação.
 *
 * Se o aluno escolheu "redação completa" mas só escreveu uma introdução
 * desenvolvida, o pipeline avalia apenas a introdução e marca os blocos
 * ausentes como não avaliados — nunca como zero.
 */
export function resolveEvaluationScope({ essayText = '', etapa = 'completa' } = {}) {
  const requestedStage = VALID_STAGES.has(etapa) ? etapa : 'completa';
  const context = analyzeTextContext(essayText);

  if (requestedStage !== 'completa') {
    const c5Applicable = requestedStage === 'conclusao';
    return {
      requestedStage,
      effectiveStage: requestedStage,
      complete: false,
      c5Applicable,
      applicability: partialApplicability(c5Applicable),
      missingParts: missingPartsFor(requestedStage),
      context
    };
  }

  if (context.blockCount >= 4) {
    return {
      requestedStage,
      effectiveStage: 'completa',
      complete: true,
      c5Applicable: true,
      applicability: {
        c1: 'total',
        c2: 'total',
        c3: 'total',
        c4: 'total',
        c5: 'total'
      },
      missingParts: [],
      context
    };
  }

  if (context.blockCount === 0) {
    return {
      requestedStage,
      effectiveStage: 'completa',
      complete: true,
      c5Applicable: false,
      applicability: { c1: 'total', c2: 'total', c3: 'total', c4: 'total', c5: 'total' },
      missingParts: [],
      context
    };
  }

  if (context.blockCount === 1) {
    const intro = context.blocks[0];
    const looksDevelopedIntro =
      context.words >= 25 ||
      (context.words >= 15 && (context.hasThesis || context.hasRepertoire));
    if (!looksDevelopedIntro) {
      // Texto realmente curto/esboço: mantém a regra de extensão da redação completa.
      return {
        requestedStage,
        effectiveStage: 'completa',
        complete: true,
        c5Applicable: false,
        applicability: { c1: 'total', c2: 'total', c3: 'total', c4: 'total', c5: 'total' },
        missingParts: [],
        context
      };
    }
    return {
      requestedStage,
      effectiveStage: 'introducao',
      complete: false,
      c5Applicable: false,
      applicability: partialApplicability(false),
      missingParts: ['desenvolvimento_1', 'desenvolvimento_2', 'conclusao'],
      context: { ...context, introBlock: intro }
    };
  }

  const conclusionPresent = context.hasConclusion;
  const missingParts =
    context.blockCount === 2
      ? conclusionPresent
        ? ['desenvolvimento_1', 'desenvolvimento_2']
        : ['desenvolvimento_2', 'conclusao']
      : conclusionPresent
        ? ['desenvolvimento_2']
        : ['conclusao'];

  return {
    requestedStage,
    effectiveStage: conclusionPresent ? 'conclusao' : 'desenvolvimento',
    complete: false,
    c5Applicable: conclusionPresent,
    applicability: partialApplicability(conclusionPresent),
    missingParts: PART_ORDER.filter((part) => missingParts.includes(part)),
    context
  };
}

function asksThesis(question) {
  return (
    /qual\s+(?:(?:é|seria|e)\s+)?(?:a\s+)?(?:sua\s+|tua\s+)?tese/i.test(question) ||
    /qual\s+(?:(?:é|seria|e)\s+)?(?:a\s+)?(?:sua\s+|tua\s+)?posi[çc][ãa]o/i.test(question) ||
    /o que\s+voc[êe]\s+quer\s+(defender|provar|demonstrar)/i.test(question) ||
    /(defina|escreva|formule)\s+(a\s+)?(sua\s+|tua\s+)?(frase\s+de\s+)?tese/i.test(question)
  );
}

function asksRepertoire(question) {
  return (
    /(qual|que)\s+(?:(?:é|seria|e|o|a)\s+)?(?:seu\s+|sua\s+)?(lei|autor|autora|dado|obra|filme|livro|refer[êe]ncia|repert[óo]rio)/i.test(question) ||
    /(acrescente|cite|traga|busque|escolha)\s+(uma\s+|um\s+)?(refer[êe]ncia|repert[óo]rio|lei|autor|dado|obra)/i.test(
      question
    )
  );
}

function asksProposalElement(question, key) {
  if (key === 'agente') {
    return /\bquem\s+(vai\s+|deve\s+|tem poder|executa|ir[áa]|ser[áa] respons[áa]vel)/i.test(question);
  }
  if (key === 'acao') {
    return /\bo que\s+(exatamente\s+)?(ser[áa] feito|vai ser feito|ser[áa] realizado)/i.test(question) ||
      /qual\s+(é|ser[áa])\s+a\s+a[çc][ãa]o/i.test(question);
  }
  if (key === 'meio') {
    return /por meio de qu[êe]/i.test(question) ||
      /qual\s+(é\s+)?o\s+meio/i.test(question) ||
      /como\s+(essa|a)\s+a[çc][ãa]o\s+(acontece|ser[áa])/i.test(question);
  }
  if (key === 'efeito') {
    return /que\s+mudan[çc]a\s+concreta/i.test(question) ||
      /para qu[êe]\s+(essa|a)\s+a[çc][ãa]o/i.test(question) ||
      /qual\s+(é\s+)?o\s+efeito/i.test(question);
  }
  if (key === 'detalhamento') {
    return /que\s+detalhe\s+torna/i.test(question) || /qual\s+detalhe/i.test(question);
  }
  return false;
}

function asksC5General(question) {
  return (
    /proposta\s+de\s+interven[çc][ãa]o/i.test(question) ||
    (/(agente|a[çc][ãa]o|meio|efeito|detalhamento)/i.test(question) &&
      /\b(qual|quem|como|o que)\b/i.test(question))
  );
}

function asksAnyProposal(question) {
  return ['agente', 'acao', 'meio', 'efeito', 'detalhamento'].some((key) =>
    asksProposalElement(question, key)
  );
}

function partQuestion(part) {
  if (part === 'desenvolvimento_1') {
    return 'Qual argumento você vai desenvolver no Desenvolvimento 1 para sustentar a tese que já está na introdução?';
  }
  if (part === 'desenvolvimento_2') {
    return 'Qual segundo argumento, diferente do primeiro, você vai apresentar no Desenvolvimento 2?';
  }
  if (part === 'conclusao') {
    return 'Qual proposta de intervenção você pretende defender na conclusão?';
  }
  return 'Qual é a sua posição sobre o tema?';
}

function fallbackQuestions({ context, errors = [], limit = 3, scope = null }) {
  const topError = Array.isArray(errors) ? errors[0] : null;
  if (topError?.trecho) {
    const snippet = truncate(topError.trecho, 70);
    return [
      `Como você reescreveria “${snippet}” para resolver o problema apontado, mantendo o sentido?`
    ].slice(0, limit);
  }

  const resolvedScope =
    scope || resolveEvaluationScope({ essayText: context.source, etapa: 'completa' });
  if (!resolvedScope.complete && resolvedScope.missingParts.length > 0) {
    return [partQuestion(resolvedScope.missingParts[0])].slice(0, limit);
  }

  if (context.hasThesis) {
    return [
      'Qual consequência da tese que você já apresentou ainda pode ficar mais explícita em um dos parágrafos?'
    ].slice(0, limit);
  }

  return ['Qual afirmação central você quer defender neste parágrafo?'].slice(0, limit);
}

/**
 * Remove perguntas que o texto já responde (ex.: pedir a tese quando a
 * introdução já apresenta uma) e evita perguntas sem sentido para o escopo.
 */
export function filterAnsweredQuestions(
  questions,
  essayText = '',
  { errors = [], limit = 3, allowMissingScope = true, scope: providedScope = null, etapa = 'completa' } = {}
) {
  const context = analyzeTextContext(essayText);
  const list = (Array.isArray(questions) ? questions : [])
    .map((question) => String(question || '').trim())
    .filter(Boolean);

  const scope = providedScope || resolveEvaluationScope({ essayText, etapa });
  const kept = [];
  const seen = new Set();

  for (const question of list) {
    const key = normalizeForMatch(question);
    if (!key || seen.has(key)) continue;

    if (context.hasThesis && asksThesis(question)) continue;
    if (context.hasRepertoire && asksRepertoire(question)) continue;
    if (context.hasConclusion) {
      if (context.proposal.agente && asksProposalElement(question, 'agente')) continue;
      if (context.proposal.acao && asksProposalElement(question, 'acao')) continue;
      if (context.proposal.meio && asksProposalElement(question, 'meio')) continue;
      if (context.proposal.efeito && asksProposalElement(question, 'efeito')) continue;
      if (context.proposal.detalhamento && asksProposalElement(question, 'detalhamento')) continue;
    } else if (
      allowMissingScope &&
      scope.missingParts.includes('conclusao') &&
      (asksC5General(question) || asksAnyProposal(question))
    ) {
      // Sem conclusão, não faz sentido cobrar agente/meio/efeito antes do
      // desenvolvimento; o próximo passo é o bloco que falta.
      continue;
    }

    seen.add(key);
    kept.push(question);
    if (kept.length >= limit) break;
  }

  if (kept.length > 0) return kept;
  return fallbackQuestions({ context, errors, limit, scope }).slice(0, limit);
}
