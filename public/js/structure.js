/**
 * Análise estrutural da redação ENEM.
 *
 * O editor trata cada parágrafo como um "bloco" da IDE: a introdução, os dois
 * desenvolvimentos e a conclusão têm papéis e critérios próprios. Este módulo é
 * determinístico e sem DOM para poder ser testado no Node e reutilizado pelo
 * tutor local.
 */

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

const ROLE_LABELS = {
  introducao: 'Introdução',
  desenvolvimento_1: 'Desenvolvimento 1',
  desenvolvimento_2: 'Desenvolvimento 2',
  conclusao: 'Conclusão',
  extra: 'Parágrafo extra'
};

export function normalizeForStructure(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function countWordsIn(text) {
  const clean = String(text || '').trim();
  return clean ? clean.split(/\s+/).length : 0;
}

export function detectThesis(text) {
  const normalized = normalizeForStructure(text);
  if (!normalized) return false;
  return THESIS_MARKERS.some((marker) => normalized.includes(marker));
}

export function detectRepertoire(text) {
  const source = String(text || '');
  if (!source.trim()) return false;
  return REPERTOIRE_PATTERNS.some((pattern) => pattern.test(source));
}

function roleFor(index, total, paragraphText) {
  if (total <= 1) return 'introducao';
  if (index === 0) return 'introducao';
  if (index === total - 1) return 'conclusao';
  if (index === 1) return 'desenvolvimento_1';
  if (index === 2) return 'desenvolvimento_2';
  return 'extra';
}

function firstSentence(text) {
  const clean = String(text || '').trim();
  if (!clean) return '';
  const match = clean.match(/^[\s\S]*?[.!?](?=\s|$)/);
  return (match ? match[0] : clean).trim();
}

/**
 * @param {string} text
 * @param {string} stage
 * @returns {{paragraphs: Array, counts: object, hasThesis: boolean, hasRepertoire: boolean, issues: Array}}
 */
export function analyzeStructure(text = '', stage = 'completa') {
  const source = String(text || '');
  const rawLines = source.split(/\r?\n/);
  const blocks = [];
  let current = null;

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    if (!line.trim()) {
      if (current) {
        blocks.push(current);
        current = null;
      }
      continue;
    }
    if (!current) current = { startLine: i + 1, endLine: i + 1, lines: [] };
    current.lines.push(line);
    current.endLine = i + 1;
  }
  if (current) blocks.push(current);

  const total = blocks.length;
  const paragraphs = blocks.map((block, index) => {
    const paragraphText = block.lines.join('\n').trim();
    const words = countWordsIn(paragraphText);
    const role = roleFor(index, total, paragraphText);
    return {
      index,
      role,
      roleLabel: ROLE_LABELS[role] || `Parágrafo ${index + 1}`,
      startLine: block.startLine,
      endLine: block.endLine,
      lines: block.endLine - block.startLine + 1,
      estimatedLines: Math.max(1, Math.ceil(words / 10)),
      words,
      text: paragraphText,
      preview: firstSentence(paragraphText).slice(0, 120),
      hasThesis: role === 'introducao' ? detectThesis(paragraphText) : false,
      hasRepertoire: detectRepertoire(paragraphText),
      hasConnective: /^["'“”‘’\-–—\s]*[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/.test(paragraphText)
    };
  });

  const intro = paragraphs.find((p) => p.role === 'introducao') || null;
  const conclusion = paragraphs.find((p) => p.role === 'conclusao') || null;
  const developments = paragraphs.filter((p) => p.role.startsWith('desenvolvimento'));

  const hasThesis = Boolean(intro?.hasThesis);
  const hasRepertoire = paragraphs.some((p) => p.hasRepertoire);

  const issues = [];
  if (stage === 'completa' && total > 0 && total < 4) {
    issues.push({
      code: 'ESTRUTURA_INCOMPLETA',
      severity: 'warning',
      line: paragraphs[total - 1]?.startLine || 1,
      message: `Estrutura com ${total} parágrafo(s); o modelo ENEM pede 4.`
    });
  }
  if (intro && !hasThesis && countWordsIn(intro.text) >= 20) {
    issues.push({
      code: 'SEM_TESE',
      severity: 'warning',
      line: intro.startLine,
      message: 'A introdução ainda não apresenta uma tese explícita.'
    });
  }
  if (source.trim() && countWordsIn(source) >= 60 && !hasRepertoire) {
    issues.push({
      code: 'SEM_REPERTORIO',
      severity: 'info',
      line: paragraphs[0]?.startLine || 1,
      message: 'Nenhum repertório sociocultural externo foi identificado.'
    });
  }
  for (const paragraph of paragraphs) {
    if (paragraph.words > 0 && paragraph.words < 22 && stage === 'completa') {
      issues.push({
        code: 'PARAGRAFO_CURTO',
        severity: 'info',
        line: paragraph.startLine,
        message: `${paragraph.roleLabel} tem apenas ${paragraph.words} palavra(s).`
      });
    }
    if (paragraph.estimatedLines > 9) {
      issues.push({
        code: 'PARAGRAFO_LONGO',
        severity: 'info',
        line: paragraph.startLine,
        message: `${paragraph.roleLabel} ocupa ~${paragraph.estimatedLines} linhas; pode diluir o argumento.`
      });
    }
  }

  const expected = stage === 'completa' ? 4 : stage === 'desenvolvimento' ? 2 : 1;
  const missingRoles = [];
  if (stage === 'completa') {
    if (!intro) missingRoles.push('introducao');
    if (developments.length < 2) {
      if (!developments.some((p) => p.role === 'desenvolvimento_1')) missingRoles.push('desenvolvimento_1');
      if (!developments.some((p) => p.role === 'desenvolvimento_2')) missingRoles.push('desenvolvimento_2');
    }
    if (!conclusion) missingRoles.push('conclusao');
  }

  return {
    paragraphs,
    counts: {
      paragraphs: total,
      words: countWordsIn(source),
      developments: developments.length,
      expected
    },
    intro,
    conclusion,
    developments,
    hasThesis,
    hasRepertoire,
    missingRoles,
    issues
  };
}

/**
 * Detecta o caso em que o aluno escolheu "redação completa" mas só escreveu
 * uma introdução desenvolvida. Nesse caso o tutor avalia só a introdução e
 * não trata a extensão como redação incompleta que zera.
 */
export function isIntroductionOnly(text, stage = 'completa') {
  if (stage !== 'completa') return false;
  const source = String(text || '');
  if (!source.trim()) return false;
  const structure = analyzeStructure(source, 'completa');
  if (structure.counts.paragraphs !== 1) return false;
  return (
    structure.hasThesis ||
    structure.hasRepertoire ||
    structure.counts.words >= 25
  );
}

export function effectiveStageFor(text, stage = 'completa') {
  return isIntroductionOnly(text, stage) ? 'introducao' : stage;
}

export function roleLabel(role) {
  return ROLE_LABELS[role] || role;
}

export function structureChecklist(structure) {
  if (!structure) return [];
  const has = (role) => structure.paragraphs.some((p) => p.role === role);
  return [
    { key: 'introducao', label: 'Introdução com repertório + tese', done: has('introducao') && structure.hasThesis },
    { key: 'desenvolvimento_1', label: 'D1 com argumento e repertório', done: has('desenvolvimento_1') },
    { key: 'desenvolvimento_2', label: 'D2 com novo argumento', done: has('desenvolvimento_2') },
    { key: 'conclusao', label: 'Conclusão com proposta C5', done: has('conclusao') }
  ];
}
