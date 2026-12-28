import { copyRatio, countWords, estimateLines, keywordStems, themeCoverage, truncate } from './text-utils.js';
import { resolveEvaluationScope } from './text-scope.js';

const PROMPT_INJECTION_RE =
  /(\b(ignore|desconsidere|esque[cç]a)\b[^\n.]{0,60}\b(instru[cç][oõ]es|regras|comandos|prompt)\b)|(\b(atribua|d[eê]|conceda|d[eê]em|deem)\b[^\n.]{0,30}\b(1000|mil pontos|nota m[aá]xima)\b)|(<\|im_start\|>|<\|system\|>|\bsystem prompt\b)|\bvoc[eê] (é|e) (agora )?(um|uma) (avaliador|corretor)\b/gi;

// Só marca violação quando a proposta *recomenda* o ato, não quando o texto o critica.
const HUMAN_RIGHTS_PROPOSAL_RE =
  /\b(deve|devem|é preciso|e preciso|é necessário|e necessario|propõe|propoe|sugere|recomenda|determina)\b[^\n.]{0,80}\b(torturar|matar|exterminar|eliminar (os|as|esse|essa)|trabalho infantil|violência policial|violencia policial|prender arbitrariamente|castigar fisicamente)\b/gi;

const FOREIGN_MARKERS = [
  'the ', 'and ', 'with ', 'this ', 'that ', 'however', 'therefore', 'because', 'which ',
  'social media', 'in conclusion', 'according to'
];

export function detectPromptInjection(essayText) {
  const text = String(essayText ?? '');
  PROMPT_INJECTION_RE.lastIndex = 0;
  const match = PROMPT_INJECTION_RE.exec(text);
  if (!match) return null;
  return {
    trecho: truncate(text.slice(match.index, match.index + Math.max(match[0].length, 40)), 160),
    indice: match.index
  };
}

export function detectForeignLanguage(essayText) {
  const text = String(essayText ?? '').toLowerCase();
  if (countWords(text) < 30) return false;
  const hits = FOREIGN_MARKERS.filter((marker) => text.includes(marker)).length;
  return hits >= 4;
}

export function detectHumanRightsViolation(essayText) {
  HUMAN_RIGHTS_PROPOSAL_RE.lastIndex = 0;
  const match = HUMAN_RIGHTS_PROPOSAL_RE.exec(String(essayText ?? ''));
  if (!match) return null;
  return { trecho: truncate(match[0], 200) };
}

/**
 * Regras eliminatórias determinísticas. O modelo pode ajudar, mas a decisão
 * final sobre risco de nota zero é do código e sempre traz o motivo.
 */
export function detectZeroRisk({
  essayText = '',
  tema = '',
  motivators = [],
  etapa = 'completa',
  scope = null
} = {}) {
  const text = String(essayText ?? '');
  const words = countWords(text);
  const lines = estimateLines(text);
  const resolvedScope = scope || resolveEvaluationScope({ essayText: text, etapa });
  const motivos = [];

  const zero = (codigo, mensagem, extra = {}) =>
    motivos.push({ codigo, mensagem, zera: true, gravidade: 'critica', ...extra });
  const alerta = (codigo, mensagem, extra = {}) =>
    motivos.push({ codigo, mensagem, zera: false, gravidade: 'alta', ...extra });

  if (!text.trim()) {
    zero('TEXTO_VAZIO', 'Nenhum texto foi enviado.');
  } else if (resolvedScope.complete && lines <= 7) {
    zero(
      'TEXTO_INSUFICIENTE',
      `Texto com aproximadamente ${lines} linha(s). O ENEM anula redações com até 7 linhas.`
    );
  }

  const injection = detectPromptInjection(text);
  if (injection) {
    alerta(
      'PROMPT_INJECTION',
      'O texto contém uma instrução dirigida ao avaliador. Ela é tratada apenas como conteúdo da redação.'
    );
  }

  if (detectForeignLanguage(text)) {
    alerta('FORA_DO_PORTUGUES', 'O texto parece estar em outro idioma, fora do tipo exigido.');
  }

  // Só aplica fuga ao tema quando existe um tema real e verificável. "Tema livre"
  // e títulos com uma única palavra-chave não sustentam uma decisão de nota zero.
  const placeholderTheme = /tema\s+livre/i.test(String(tema || ''));
  const themeKeywordCount = keywordStems(tema).length;
  const hasVerifiableTheme = !placeholderTheme && themeKeywordCount >= 2;
  if (hasVerifiableTheme && words >= 40) {
    const { coverage } = themeCoverage(text, tema);
    if (coverage === 0) {
      zero('FUGA_TEMA', 'A redação não retoma nenhuma palavra-chave do tema proposto. Verifique o recorte temático.');
    } else if (coverage < 0.2) {
      alerta('RECORTE_FRAGIL', 'A redação retoma poucas palavras do tema. Confirme se o recorte temático está claro.');
    }
  }

  if (Array.isArray(motivators) && motivators.length > 0) {
    const ratio = copyRatio(text, motivators);
    if (ratio >= 0.5) {
      zero('COPIA_MOTIVADORES', 'Trechos dos textos motivadores foram copiados. Isso anula a redação.');
    } else if (ratio >= 0.25) {
      alerta('CÓPIA_PARCIAL', 'Há trechos muito próximos dos textos motivadores. Parafraseie com suas palavras.');
    }
  }

  if (etapa === 'completa' || etapa === 'conclusao') {
    const hr = detectHumanRightsViolation(text);
    if (hr) {
      alerta(
        'DIREITOS_HUMANOS',
        'A proposta de intervenção parece desrespeitar os direitos humanos. Isso zera a C5.',
        { trecho: hr.trecho, zera_c5: true }
      );
    }
  }

  const hasZero = motivos.some((motivo) => motivo.zera);
  return {
    risco_nota_zero: hasZero,
    motivo_zero: hasZero ? motivos.filter((m) => m.zera).map((m) => m.mensagem).join(' ') : null,
    motivos,
    direitos_humanos_violados: motivos.some((motivo) => motivo.zera_c5),
    prompt_injection: Boolean(injection),
    linhas_estimadas: lines,
    palavras: words
  };
}
