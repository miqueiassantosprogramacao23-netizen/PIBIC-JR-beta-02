/**
 * Diff de linhas simples (LCS) para o controle de versões da redação.
 * Funciona no navegador e no Node, sem dependências.
 */

export function diffLines(oldText = '', newText = '') {
  const oldLines = String(oldText || '').split('\n');
  const newLines = String(newText || '').split('\n');

  const n = oldLines.length;
  const m = newLines.length;
  // Matriz (n+1) x (m+1) com o tamanho da maior subsequência comum.
  const table = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (oldLines[i] === newLines[j]) {
        table[i][j] = table[i + 1][j + 1] + 1;
      } else {
        table[i][j] = Math.max(table[i + 1][j], table[i][j + 1]);
      }
    }
  }

  const changes = [];
  let i = 0;
  let j = 0;
  let oldLine = 1;
  let newLine = 1;
  while (i < n && j < m) {
    if (oldLines[i] === newLines[j]) {
      changes.push({ type: 'same', oldLine, newLine, text: oldLines[i] });
      i += 1;
      j += 1;
      oldLine += 1;
      newLine += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      changes.push({ type: 'del', oldLine, newLine: null, text: oldLines[i] });
      i += 1;
      oldLine += 1;
    } else {
      changes.push({ type: 'add', oldLine: null, newLine, text: newLines[j] });
      j += 1;
      newLine += 1;
    }
  }
  while (i < n) {
    changes.push({ type: 'del', oldLine, newLine: null, text: oldLines[i] });
    i += 1;
    oldLine += 1;
  }
  while (j < m) {
    changes.push({ type: 'add', oldLine: null, newLine, text: newLines[j] });
    j += 1;
    newLine += 1;
  }
  return changes;
}

export function diffStats(changes = []) {
  let added = 0;
  let removed = 0;
  let same = 0;
  for (const change of changes) {
    if (change.type === 'add') added += 1;
    else if (change.type === 'del') removed += 1;
    else same += 1;
  }
  return { added, removed, same, changed: added + removed };
}

/**
 * Gera um diff unificado textual (para fallback sem Monaco).
 */
export function unifiedDiffText(oldText, newText, context = 2) {
  const changes = diffLines(oldText, newText);
  const stats = diffStats(changes);
  if (stats.changed === 0) return { text: 'Nenhuma alteração entre as versões.', stats, changes };

  const keep = new Set();
  changes.forEach((change, index) => {
    if (change.type === 'same') return;
    for (let k = Math.max(0, index - context); k <= Math.min(changes.length - 1, index + context); k += 1) {
      keep.add(k);
    }
  });

  const output = [];
  let previousKept = -2;
  changes.forEach((change, index) => {
    if (!keep.has(index)) return;
    if (index !== previousKept + 1) output.push('…');
    previousKept = index;
    const prefix = change.type === 'add' ? '+' : change.type === 'del' ? '-' : ' ';
    output.push(`${prefix} ${change.text}`);
  });

  return {
    text: output.join('\n'),
    stats,
    changes
  };
}

export function wordDiffSummary(oldText, newText) {
  const oldWords = new Set(
    String(oldText || '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
  );
  const newWords = new Set(
    String(newText || '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
  );
  let added = 0;
  let removed = 0;
  for (const word of newWords) if (!oldWords.has(word)) added += 1;
  for (const word of oldWords) if (!newWords.has(word)) removed += 1;
  return { added, removed };
}
