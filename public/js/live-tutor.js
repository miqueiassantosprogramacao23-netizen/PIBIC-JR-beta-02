/**
 * Tutor ao vivo no editor.
 *
 * Este módulo concentra as regras determinísticas do tutor ao vivo:
 * - quando analisar (pausa de ~2s ou fim de frase, nunca no meio de palavra);
 * - qual trecho real sublinhar;
 * - qual diagnóstico único exibir na caixa acima da linha;
 * - o que a caixa explica (erro + como melhorar), sem reescrever o texto.
 *
 * Nada aqui grava no chat nem altera o texto do aluno.
 */

import { pickFocusProblem } from './coach.js';

export const LIVE_TUTOR_PAUSE_MS = 2000;
export const LIVE_TUTOR_SENTENCE_MS = 450;

const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;

function isWordChar(char) {
  return Boolean(char && WORD_CHAR_RE.test(char));
}

function clampOffset(text, offset) {
  const source = String(text || '');
  const value = Number(offset);
  if (!Number.isFinite(value)) return source.length;
  return Math.max(0, Math.min(source.length, Math.trunc(value)));
}

export function isMidWord(text, offset) {
  const source = String(text || '');
  const pos = clampOffset(source, offset);
  if (pos <= 0 || pos >= source.length) return false;
  return isWordChar(source[pos - 1]) && isWordChar(source[pos]);
}

export function isAtSentenceEnd(text, offset) {
  const source = String(text || '');
  const pos = clampOffset(source, offset);
  if (isMidWord(source, pos)) return false;
  const before = source.slice(0, pos);
  if (!/[.!?…](?:["'”’)\]]*)\s*$/.test(before)) return false;
  const after = source[pos] ?? '';
  return !after || /\s/.test(after);
}

/**
 * Decide se a análise pode rodar agora e quanto esperar.
 * Em composição (IME) ou com o cursor dentro de uma palavra, não agenda.
 */
export function planLiveTutorCheck({ text = '', offset = null, composing = false } = {}) {
  const source = String(text || '');
  const pos = offset == null ? source.length : clampOffset(source, offset);
  if (composing) {
    return { allowed: false, delayMs: 0, reason: 'composing' };
  }
  if (isMidWord(source, pos)) {
    return { allowed: false, delayMs: 0, reason: 'mid-word' };
  }
  if (isAtSentenceEnd(source, pos)) {
    return { allowed: true, delayMs: LIVE_TUTOR_SENTENCE_MS, reason: 'sentence-end' };
  }
  return { allowed: true, delayMs: LIVE_TUTOR_PAUSE_MS, reason: 'pause' };
}

function boundariesOk(source, trecho, start) {
  const end = start + trecho.length;
  if (isWordChar(trecho[0]) && isWordChar(source[start - 1])) return false;
  if (isWordChar(trecho[trecho.length - 1]) && isWordChar(source[end])) return false;
  return true;
}

function lineStartAt(source, lineNumber) {
  let start = 0;
  for (let line = 1; line < lineNumber; line += 1) {
    const next = source.indexOf('\n', start);
    if (next < 0) return -1;
    start = next + 1;
  }
  return start;
}

/**
 * Localiza o trecho literal no texto, preferindo a ocorrência da linha
 * indicada e evitando casar dentro de outra palavra. Devolve offsets reais
 * (início exclusivo, fim exclusivo) e a linha/colunas 1-based equivalentes
 * às do Monaco, ou null se o trecho não existir mais.
 */
export function findTrechoRange(text, trecho, { line = null } = {}) {
  const source = String(text ?? '');
  const clean = String(trecho ?? '').trim();
  if (!source || !clean) return null;

  const starts = [];
  const lowerSource = source.toLowerCase();
  const lowerClean = clean.toLowerCase();

  const preferred = Number(line);
  if (Number.isFinite(preferred) && preferred > 0) {
    const lineStart = lineStartAt(source, Math.trunc(preferred));
    if (lineStart >= 0) {
      const newline = source.indexOf('\n', lineStart);
      const lineEnd = newline < 0 ? source.length : newline;
      let at = source.indexOf(clean, lineStart);
      if (at >= 0 && at + clean.length <= lineEnd) {
        starts.push(at);
      } else {
        const within = lowerSource.slice(lineStart, lineEnd).indexOf(lowerClean);
        if (within >= 0) starts.push(lineStart + within);
      }
    }
  }

  if (starts.length === 0) {
    let at = source.indexOf(clean);
    while (at >= 0 && starts.length < 30) {
      starts.push(at);
      at = source.indexOf(clean, at + Math.max(1, clean.length));
    }
    if (starts.length === 0) {
      at = lowerSource.indexOf(lowerClean);
      while (at >= 0 && starts.length < 30) {
        starts.push(at);
        at = lowerSource.indexOf(lowerClean, at + Math.max(1, clean.length));
      }
    }
  }

  if (starts.length === 0) return null;
  const start = starts.find((candidate) => boundariesOk(source, clean, candidate));
  if (start == null) return null;
  const end = start + clean.length;

  const before = source.slice(0, start);
  const lineNumber = before.split('\n').length;
  const lineStart = before.lastIndexOf('\n') + 1;
  const startColumn = start - lineStart + 1;
  const beforeEnd = source.slice(0, end);
  const endLine = beforeEnd.split('\n').length;
  const endLineStart = beforeEnd.lastIndexOf('\n') + 1;
  const endColumn = end - endLineStart + 1;

  return {
    start,
    end,
    line: lineNumber,
    endLine,
    startColumn,
    endColumn,
    trecho: source.slice(start, end)
  };
}

export function locateProblemRange(text, problem) {
  if (!problem?.trecho) return null;
  return findTrechoRange(text, problem.trecho, { line: problem.line });
}

export function liveTutorProblemKey(problem) {
  if (!problem) return '';
  const code = problem.code || problem.competencia || 'GERAL';
  const line = Number(problem.line) || 0;
  const trecho = String(problem.trecho || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  return `${code}|${line}|${trecho}`;
}

/**
 * Escolhe um único diagnóstico para a caixa ao vivo. Só considera problemas
 * com trecho localizável no texto (o sublinhado é sempre no trecho real) e
 * ignora os que o aluno já dispensou. Prioriza o parágrafo/linha do cursor e
 * depois a linha visível; dentro desse recorte mantém a prioridade pedagógica.
 */
export function selectLiveTutorProblem({
  problems = [],
  text = '',
  cursorOffset = 0,
  ignoredKeys = null,
  visibleRange = null,
  level = 'intermediario'
} = {}) {
  const source = String(text || '');
  const cursor = clampOffset(source, cursorOffset);
  const ignored = ignoredKeys instanceof Set ? ignoredKeys : new Set(ignoredKeys || []);
  const cursorLine = source.slice(0, cursor).split('\n').length;
  const visibleStart = Number(visibleRange?.startLine);
  const visibleEnd = Number(visibleRange?.endLine);
  const hasVisibleRange = Number.isFinite(visibleStart) && Number.isFinite(visibleEnd);

  const candidates = [];
  for (const problem of problems || []) {
    if (!problem?.trecho) continue;
    const key = liveTutorProblemKey(problem);
    if (!key || ignored.has(key)) continue;
    const range = locateProblemRange(source, problem);
    if (!range) continue;
    if (hasVisibleRange && (range.line < visibleStart || range.line > visibleEnd)) continue;
    const distance =
      cursor < range.start ? range.start - cursor : cursor > range.end ? cursor - range.end : 0;
    candidates.push({ problem, key, range, distance });
  }

  if (candidates.length === 0) return null;

  const sameLine = candidates.filter(
    (item) => item.range.line <= cursorLine && (item.range.endLine || item.range.line) >= cursorLine
  );
  const near = sameLine.length > 0 ? sameLine : candidates.filter((item) => item.distance <= 240);
  const pool = near.length > 0 ? near : candidates;
  const chosen = pickFocusProblem(
    pool.map((item) => item.problem),
    level
  );
  const found = pool.find((item) => item.problem === chosen) || pool[0];
  return { problem: found.problem, key: found.key, range: found.range };
}

/**
 * Monta o conteúdo da caixa única: headline, erro e melhoria. A "melhoria" é
 * uma orientação/pergunta (nunca uma frase reescrita para copiar).
 */
export function buildLiveTutorCard({ problem, coach = null, line = null } = {}) {
  if (!problem) return null;
  const trecho = String(problem.trecho || '').trim();
  const problemMessage = String(problem.message || '').trim();
  const coachMessage = String(coach?.message || '').trim();
  const error = problemMessage || coachMessage || 'Há um ponto que pode ser melhorado neste trecho.';
  const question = String(coach?.questions?.[0] || '').trim();
  const improvement = String(
    coach?.hint || problem.hint || coach?.task || question || ''
  ).trim();
  const finalImprovement =
    improvement || 'Releia o trecho e pergunte-se como deixá-lo mais claro e coeso.';
  const finalQuestion =
    question && question !== finalImprovement && !finalImprovement.includes(question)
      ? question
      : '';

  return {
    key: liveTutorProblemKey(problem),
    headline: String(coach?.headline || 'Ponto de atenção').trim(),
    focus: problem.competencia || coach?.focus || 'GERAL',
    severity: problem.severity || coach?.severity || 'info',
    line: Number(line) || Number(problem.line) || null,
    trecho,
    error,
    improvement: finalImprovement,
    question: finalQuestion
  };
}

export function isLiveTutorProblemPresent(activeKey, problems = []) {
  if (!activeKey) return false;
  return (problems || []).some((problem) => liveTutorProblemKey(problem) === activeKey);
}
