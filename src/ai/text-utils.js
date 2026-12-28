/**
 * Utilitários de texto compartilhados pelo pipeline de avaliação.
 * Nada aqui depende de provedor de IA: são funções puras e testáveis.
 */

const WORD_RE = /[A-Za-zÀ-ÖØ-öø-ÿ0-9]+(?:['’-][A-Za-zÀ-ÖØ-öø-ÿ0-9]+)*/g;

export function normalizeForMatch(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalização mais agressiva: remove pontuação, mantendo apenas letras/números/espaços. */
export function normalizeLoose(value) {
  return normalizeForMatch(value).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function countWords(text) {
  const clean = String(text ?? '').trim();
  if (!clean) return 0;
  return (clean.match(WORD_RE) || []).length;
}

/** Estimativa de linhas manuscritas (~10 palavras por linha, com mínimo de quebras explícitas). */
export function estimateLines(text) {
  const clean = String(text ?? '').trim();
  if (!clean) return 0;
  const explicit = clean.split(/\r?\n/).filter((line) => line.trim()).length || 1;
  const byWords = Math.ceil(countWords(clean) / 10);
  return Math.max(explicit, byWords, 1);
}

export function lineOfIndex(text, index) {
  if (!Number.isFinite(index) || index < 0) return null;
  return String(text).slice(0, index).split('\n').length;
}

/**
 * Blocos de parágrafo separados por linha em branco. Quando o texto não tem
 * linha em branco, aceita parágrafos separados por uma quebra simples — desde
 * que as linhas pareçam frases completas, para não dividir uma introdução
 * quebrada visualmente em várias linhas.
 */
export function splitParagraphBlocks(text) {
  const source = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (!source) return [];
  const blocks = source
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  if (blocks.length > 1) return blocks;

  const lines = source
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length <= 1) return blocks;
  const looksLikeParagraphs =
    lines.every((line) => countWords(line) >= 4) &&
    lines.filter((line) => /[.!?…]["'”’)]?$/.test(line)).length >= 2;
  return looksLikeParagraphs ? lines : blocks;
}

export function splitParagraphs(text) {
  const source = String(text ?? '').replace(/\r\n/g, '\n');
  const blocks = source.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);
  if (blocks.length > 1) {
    let cursor = 0;
    const offset = source;
    return blocks.map((block) => {
      const start = offset.indexOf(block, cursor);
      const startLine = start >= 0 ? lineOfIndex(offset, start) : null;
      if (start >= 0) cursor = start + block.length;
      return { text: block, startLine };
    });
  }

  return source
    .split('\n')
    .map((line, index) => ({ text: line.trim(), startLine: index + 1 }))
    .filter((paragraph) => paragraph.text);
}

const STOPWORDS = new Set(
  `a o as os um uma uns umas de da do das dos em na no nas nos por pelo pela pelos pelas para pra
   com sem sob sobre entre ate apos antes depois que se como mais menos muito muita muitos muitas
   ja nao sim tambem quando onde qual quais quem cujo cuja ser estar ter haver fazer poder dever
   esse essa isso este esta isto aquele aquela aquilo seu sua seus suas nosso nossa nossos nossas
   lhe lhes ele ela eles elas eu tu voce voces nos vos me te lhe nos
   the of and to in is are for on with as at by from or an be this that it`
    .split(/\s+/)
    .filter(Boolean)
);

export function contentWords(text) {
  const seen = new Set();
  const result = [];
  for (const raw of String(text ?? '').match(WORD_RE) || []) {
    const word = normalizeForMatch(raw);
    if (word.length < 4 || STOPWORDS.has(word) || seen.has(word)) continue;
    seen.add(word);
    result.push(word);
  }
  return result;
}

/** Radical grosseiro (6 primeiros caracteres) para tolerar flexões: valorização/valorizar. */
export function stem(word) {
  return normalizeForMatch(word).replace(/[^a-z0-9]/g, '').slice(0, 6);
}

export function keywordStems(text) {
  return Array.from(new Set(contentWords(text).map(stem))).filter(Boolean);
}

/** Percentual de stems do tema presentes no texto. */
export function themeCoverage(text, tema) {
  const keywords = keywordStems(tema);
  if (keywords.length === 0) return { coverage: 1, matched: [], missing: [], keywords: [] };
  const essayStems = new Set(keywordStems(text));
  const matched = keywords.filter((keyword) => essayStems.has(keyword));
  return {
    coverage: matched.length / keywords.length,
    matched,
    missing: keywords.filter((keyword) => !essayStems.has(keyword)),
    keywords
  };
}

/**
 * Mapa de coesão interparágrafo (C4): quais operadores abrem cada parágrafo,
 * quais parágrafos ficaram sem articulação e quais operadores se repetem.
 */
export function analyzeCohesion(paragraphs, openers = []) {
  const normalized = openers
    .map((opener) => ({ raw: String(opener || '').trim(), norm: normalizeLoose(opener) }))
    .filter((item) => item.norm);
  const text = Array.isArray(paragraphs) ? paragraphs : [];
  const used = [];
  const missing = [];
  const counts = new Map();

  for (let index = 1; index < text.length; index += 1) {
    const paragraph = text[index];
    const start = normalizeLoose(paragraph?.text || '').slice(0, 90);
    const match = start ? normalized.find((opener) => start.startsWith(opener.norm)) : null;
    if (match) {
      used.push({
        paragrafo: index + 1,
        linha: paragraph?.startLine ?? null,
        operador: match.raw
      });
      counts.set(match.norm, (counts.get(match.norm) || 0) + 1);
    } else {
      missing.push({ paragrafo: index + 1, linha: paragraph?.startLine ?? null });
    }
  }

  const repeated = Array.from(
    new Set(used.filter((item) => (counts.get(normalizeLoose(item.operador)) || 0) > 1).map((item) => item.operador))
  );

  return {
    paragrafos: text.length,
    usados: used,
    sem_operador: missing,
    repetidos: repeated
  };
}

/**
 * Conta quantos parágrafos (a partir do segundo) começam com um operador
 * interparágrafo conhecido. É uma checagem determinística de C4: não depende
 * do que o modelo afirma sobre a própria contagem.
 */
export function countInterparagraphOperators(paragraphs, openers = []) {
  return analyzeCohesion(paragraphs, openers).usados.length;
}

/** Conjunto de n-gramas normalizados, usado para detectar cópia dos textos motivadores. */
export function shingles(text, size = 5) {
  const words = normalizeLoose(text).split(' ').filter(Boolean);
  const set = new Set();
  for (let i = 0; i + size <= words.length; i += 1) {
    set.add(words.slice(i, i + size).join(' '));
  }
  return set;
}

/** Fração dos n-gramas da redação que aparecem nos textos motivadores. */
export function copyRatio(essayText, motivators) {
  const source = Array.isArray(motivators) ? motivators.join('\n') : String(motivators || '');
  const essayShingles = shingles(essayText);
  if (essayShingles.size === 0) return 0;
  const sourceShingles = shingles(source);
  if (sourceShingles.size === 0) return 0;
  let copied = 0;
  for (const shingle of essayShingles) {
    if (sourceShingles.has(shingle)) copied += 1;
  }
  return copied / essayShingles.size;
}

export function truncate(value, max = 240) {
  const text = String(value ?? '').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
