import { lineOfIndex, truncate } from './text-utils.js';

const MIN_QUOTE_LENGTH = 3;
const MAX_ERRORS = 15;

/**
 * Constrói uma versão normalizada do texto (sem acentos, caixa baixa, pontuação)
 * mantendo o mapa de cada caractere normalizado para o índice original.
 * Isso permite localizar citações "literais" com tolerância a acento/pontuação,
 * sem aceitar trechos que não existem de fato.
 */
function buildSearchIndex(text) {
  const chars = [];
  const map = [];
  let lastWasSpace = true;

  for (let i = 0; i < text.length; i += 1) {
    const decomposed = text[i].normalize('NFD');
    for (const base of decomposed) {
      if (/[\u0300-\u036f]/.test(base)) continue;
      const lower = base.toLowerCase();
      if (/\s/.test(lower)) {
        if (lastWasSpace) continue;
        chars.push(' ');
        map.push(i);
        lastWasSpace = true;
        continue;
      }
      if (!/[a-z0-9]/.test(lower)) continue;
      chars.push(lower);
      map.push(i);
      lastWasSpace = false;
    }
  }

  while (chars.length > 0 && chars[chars.length - 1] === ' ') {
    chars.pop();
    map.pop();
  }

  return { normalized: chars.join(''), map };
}

/**
 * Localiza uma citação no texto do aluno.
 * Retorna null quando o trecho não existe (não inventa linha nem "corrige" a citação).
 */
export function locateEvidence(essayText, trecho) {
  const source = String(essayText ?? '');
  const quote = String(trecho ?? '').trim();
  if (!source || !quote) return null;

  const quoteIndex = buildSearchIndex(quote);
  if (quoteIndex.normalized.replace(/\s+/g, '').length < MIN_QUOTE_LENGTH) return null;

  const essayIndex = buildSearchIndex(source);
  const position = essayIndex.normalized.indexOf(quoteIndex.normalized);
  if (position < 0) return null;

  const start = essayIndex.map[position];
  const lastChar = position + quoteIndex.normalized.length - 1;
  const end = essayIndex.map[lastChar] + 1;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;

  return {
    index: start,
    line: lineOfIndex(source, start),
    literal: source.slice(start, end).replace(/\s+/g, ' ').trim()
  };
}

function normalizeError(error) {
  const competencia = String(error?.competencia || 'GERAL').toUpperCase();
  return {
    competencia: ['C1', 'C2', 'C3', 'C4', 'C5'].includes(competencia) ? competencia : 'GERAL',
    codigo_erro: String(error?.codigo_erro || 'ERRO_NAO_CLASSIFICADO').toUpperCase(),
    descricao: truncate(error?.descricao || '', 400),
    gravidade: ['leve', 'media', 'grave'].includes(error?.gravidade) ? error.gravidade : 'media',
    origem: error?.origem === 'sistema' ? 'sistema' : 'ia'
  };
}

/**
 * Filtra apontamentos sem citação literal válida.
 * Apontamentos válidos recebem a linha real (calculada) e a citação exata do texto.
 */
export function validateEvidence(errors, essayText, { maxErrors = MAX_ERRORS } = {}) {
  const accepted = [];
  const dropped = [];
  const seen = new Set();

  for (const raw of Array.isArray(errors) ? errors : []) {
    const normalized = normalizeError(raw);
    const match = locateEvidence(essayText, raw?.trecho);

    if (!match) {
      dropped.push({
        ...normalized,
        motivo: String(raw?.trecho || '').trim() ? 'trecho_inexistente' : 'sem_trecho'
      });
      continue;
    }

    const key = `${normalized.competencia}|${normalized.codigo_erro}|${match.literal.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    accepted.push({
      ...normalized,
      descricao: normalized.descricao || 'Apontamento do tutor.',
      linha: match.line,
      trecho: match.literal,
      indice: match.index
    });

    if (accepted.length >= maxErrors) break;
  }

  return {
    erros: accepted,
    descartados: dropped,
    resumo: {
      recebidos: Array.isArray(errors) ? errors.length : 0,
      aceitos: accepted.length,
      descartados: dropped.length
    }
  };
}

/** Valida também a citação de acerto ("elogio_pontual") quando o modelo enviar uma. */
export function validatePraise(trecho, essayText) {
  return locateEvidence(essayText, trecho) || null;
}

export { MAX_ERRORS };
