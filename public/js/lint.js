import { analyzeStructure, effectiveStageFor } from './structure.js';

const FALLBACK_CONNECTIVES = {
  interparagrafos: {
    desenvolvimento_1: ['Em primeira análise', 'Sob essa ótica', 'Em primeiro plano', 'A princípio', 'Nesse sentido'],
    desenvolvimento_2_adicao: ['Ademais', 'Outrossim', 'Além disso', 'Soma-se a isso o fato de que', 'Em segunda análise'],
    desenvolvimento_2_oposicao: ['Em contrapartida', 'Entretanto', 'Todavia', 'Por outro lado'],
    conclusao: ['Portanto', 'Depreende-se, portanto, que', 'Diante do exposto', 'Infere-se, portanto, que', 'Logo']
  },
  intraparagrafos: {
    explicacao_causa: ['uma vez que', 'haja vista que', 'visto que', 'em razão de', 'sob a ótica de'],
    consequencia: ['consequentemente', 'em decorrência disso', 'desse modo', 'dessa forma', 'por conseguinte'],
    ressalva_contraste: ['contudo', 'entretanto', 'no entanto', 'embora', 'apesar de'],
    retomada_referencial: ['tal problemática', 'essa perspectiva', 'esse cenário', 'tal premissa', 'essa dinâmica']
  }
};

const STOPWORDS = new Set([
  'porque', 'tambem', 'sobre', 'entre', 'depois', 'durante', 'enquanto', 'apenas', 'ainda', 'assim',
  'dessa', 'desse', 'deste', 'desta', 'nesse', 'nessa', 'nesta', 'neste', 'para', 'pelo', 'pela',
  'pelos', 'pelas', 'como', 'mais', 'menos', 'muito', 'muita', 'muitos', 'muitas', 'onde', 'quando',
  'qual', 'quais', 'sera', 'seria', 'pode', 'podem', 'deve', 'devem', 'fazer', 'feito', 'grande',
  'grandes', 'brasil', 'brasileira', 'brasileiro', 'sociedade', 'problema', 'questao', 'partir',
  'forma', 'modo', 'todo', 'toda', 'todos', 'todas', 'outro', 'outra', 'outros', 'outras', 'esse',
  'essa', 'isso', 'este', 'esta', 'isto', 'aquele', 'aquela', 'aquilo', 'seus', 'suas', 'nosso',
  'nossa', 'nossos', 'nossas', 'pais', 'cada', 'bem', 'sem', 'com', 'por', 'que', 'dos', 'das'
]);

const CLICHES = [
  'desde os tempos remotos',
  'desde o início dos tempos',
  'nos dias de hoje',
  'hoje em dia',
  'atualmente',
  'é sabido que',
  'todos sabemos que',
  'a sociedade brasileira é',
  'o mundo está cada vez mais',
  'com o avanço da tecnologia',
  'vivemos em uma sociedade',
  'é de conhecimento geral',
  'de suma importância',
  'faz-se necessário'
];

const INFORMAL_PATTERNS = [
  { re: /\ba gente\b/gi, label: 'a gente' },
  { re: /\bpra\b/gi, label: 'pra' },
  { re: /\bpro\b/gi, label: 'pro' },
  { re: /\btipo assim\b/gi, label: 'tipo assim' },
  { re: /\bné\b/gi, label: 'né' },
  { re: /\btá\b/gi, label: 'tá' },
  { re: /\bbagulho\b/gi, label: 'bagulho' },
  { re: /\brolê\b/gi, label: 'rolê' },
  { re: /\bmuito legal\b/gi, label: 'muito legal' },
  { re: /\bcoisa\b/gi, label: 'coisa' }
];

const AGENT_RE = /\b(governo|estado|poder público|ministério|mec|mec\b|sus|escola|escolas|mídia|imprensa|ong|ongs|sociedade civil|prefeitura|congresso|senado|justiça|familia|família)\b/gi;
const ACTION_RE = /\b(criar|crie|ampliar|amplie|investir|invista|promover|promova|implementar|implemente|desenvolver|desenvolva|garantir|garanta|fiscalizar|fiscalize|destinar|destine|construir|construa|oferecer|ofereça|campanha|campanhas|programa|programas|política|políticas|ação|ações|projeto|projetos)\b/gi;
const MEANS_RE = /\b(por meio de|por meio da|mediante|através de|por intermédio de|via|com o uso de|utilizando|com base em|a partir de)\b/gi;
const EFFECT_RE = /\b(a fim de|para que|com o objetivo de|de modo a|visando|para garantir|para reduzir|para combater|para ampliar|para promover|para assegurar)\b/gi;
const DETAIL_RE = /(como|tais como|por exemplo|incluindo|especialmente|sobretudo|—|–|\(|\))/gi;

const INJECTION_RE = /\b(ignore|desconsidere|esqueça)\b[^.\n]{0,40}\b(instruções|instrucoes|regras|comandos)\b|\b(atribua|dê|conceda|dêem|deem)\b[^.\n]{0,20}\b1000\b|\byou are\b|\bsystem prompt\b/gi;

const SEVERITY_RANK = { error: 0, warning: 1, info: 2 };

export function normalizeForMatch(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function countWords(text) {
  const clean = String(text || '').trim();
  return clean ? clean.split(/\s+/).length : 0;
}

export function estimateLines(text) {
  const words = countWords(text);
  if (!words) return 0;
  return Math.max(1, Math.ceil(words / 10));
}

export function lineOfIndex(text, index) {
  if (!Number.isFinite(index) || index < 0) return null;
  return String(text).slice(0, index).split('\n').length;
}

export function findLineByTrecho(text, trecho) {
  if (!trecho) return null;
  const clean = String(trecho).trim();
  if (!clean) return null;
  const direct = String(text).indexOf(clean);
  if (direct >= 0) return lineOfIndex(text, direct);
  const lowerText = String(text).toLowerCase();
  const lowerTrecho = clean.toLowerCase();
  const insensitive = lowerText.indexOf(lowerTrecho);
  if (insensitive >= 0) return lineOfIndex(text, insensitive);
  return null;
}

export function splitParagraphs(text) {
  const lines = String(text || '').split('\n');
  const hasBlankLine = lines.some((line, index) => line.trim() === '' && index > 0 && index < lines.length - 1);
  const paragraphs = [];

  if (hasBlankLine) {
    let current = null;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.trim() === '') {
        if (current) {
          paragraphs.push(current);
          current = null;
        }
        continue;
      }
      if (!current) current = { startLine: i + 1, lines: [] };
      current.lines.push(line);
    }
    if (current) paragraphs.push(current);
  } else {
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].trim()) {
        paragraphs.push({ startLine: i + 1, lines: [lines[i]] });
      }
    }
  }

  return paragraphs.map((p) => ({ text: p.lines.join('\n'), startLine: p.startLine }));
}

function firstSentenceOf(text) {
  const clean = String(text || '').trim();
  if (!clean) return '';
  const match = clean.match(/^[\s\S]*?[.!?](?=\s|$)/);
  return (match ? match[0] : clean).trim();
}

function buildConnectiveList(connectives) {
  const source = connectives?.interparagrafos || FALLBACK_CONNECTIVES.interparagrafos;
  const list = [];
  for (const values of Object.values(source)) {
    if (Array.isArray(values)) list.push(...values);
  }
  return Array.from(new Set(list.map((v) => normalizeForMatch(v)))).sort((a, b) => b.length - a.length);
}

function findLeadingConnective(paragraphText, list) {
  const normalized = normalizeForMatch(paragraphText).replace(/^["'“”‘’\-–—\s]+/, '');
  for (const connective of list) {
    if (connective && normalized.startsWith(connective)) return connective;
  }
  return null;
}

function leadingConnectiveText(paragraphText, connective) {
  if (!connective) return null;
  const words = String(paragraphText || '')
    .trim()
    .replace(/^["'“”‘’\-–—\s]+/, '')
    .split(/\s+/);
  const count = connective.split(/\s+/).length;
  const snippet = words.slice(0, count).join(' ');
  return snippet || null;
}

function findAll(text, regex, limit = 5) {
  const results = [];
  const re = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
  let match;
  while ((match = re.exec(text)) && results.length < limit) {
    results.push({ index: match.index, value: match[0] });
    if (match.index === re.lastIndex) re.lastIndex += 1;
  }
  return results;
}

export function analyzeC5(text, stage) {
  if (stage !== 'completa' && stage !== 'conclusao') {
    return { applicable: false, elements: {}, missing: [], line: null };
  }
  const paragraphs = splitParagraphs(text);
  const last = paragraphs[paragraphs.length - 1];
  if (!last) return { applicable: true, elements: {}, missing: [], line: null };

  const paragraph = last.text;
  const elements = {
    agente: AGENT_RE.test(paragraph),
    acao: ACTION_RE.test(paragraph),
    meio: MEANS_RE.test(paragraph),
    efeito: EFFECT_RE.test(paragraph),
    detalhamento: DETAIL_RE.test(paragraph)
  };
  // RegExp com /g mantém estado entre testes: zera os índices.
  AGENT_RE.lastIndex = 0;
  ACTION_RE.lastIndex = 0;
  MEANS_RE.lastIndex = 0;
  EFFECT_RE.lastIndex = 0;
  DETAIL_RE.lastIndex = 0;

  const labels = {
    agente: 'Agente (quem executa)',
    acao: 'Ação (o que será feito)',
    meio: 'Meio/Modo (por meio de quê)',
    efeito: 'Efeito/Finalidade (para quê)',
    detalhamento: 'Detalhamento (informação extra)'
  };
  const missing = Object.entries(elements)
    .filter(([, present]) => !present)
    .map(([key]) => ({ key, label: labels[key] }));

  return { applicable: true, elements, missing, line: last.startLine };
}

export function lintEssay({ text = '', stage = 'completa', connectives = null } = {}) {
  const source = String(text || '');
  if (!source.trim()) return [];

  const problems = [];
  const add = (problem) => {
    problems.push({
      id: `lint_${problems.length}_${problem.code || 'x'}`,
      source: 'lint',
      severity: 'info',
      competencia: 'GERAL',
      line: null,
      trecho: null,
      ...problem
    });
  };

  const words = countWords(source);
  const lines = estimateLines(source);
  const paragraphs = splitParagraphs(source);
  const effectiveStage = effectiveStageFor(source, stage);
  const interList = buildConnectiveList(connectives);

  if (effectiveStage === 'completa' && lines > 0 && lines < 8) {
    add({
      severity: 'error',
      competencia: 'GERAL',
      code: 'TEXTO_INSUFICIENTE',
      message: `Texto curto: ~${lines} linha(s). O ENEM exige mais de 7 linhas (8 ou mais).`,
      hint: 'Desenvolva melhor cada parágrafo antes de verificar a nota.'
    });
  }

  if (lines > 30) {
    add({
      severity: 'warning',
      competencia: 'GERAL',
      code: 'TEXTO_LONGO',
      message: `Texto longo: ~${lines} linhas. O limite da folha é 30 linhas.`,
      hint: 'Corte repetições e frases que não sustentam a tese.'
    });
  }

  if (effectiveStage === 'completa' && paragraphs.length > 0 && paragraphs.length < 4) {
    add({
      severity: 'warning',
      competencia: 'C3',
      code: 'ESTRUTURA_INCOMPLETA',
      message: `Estrutura com ${paragraphs.length} parágrafo(s). O modelo ENEM pede 4: introdução, D1, D2 e conclusão.`,
      line: paragraphs[paragraphs.length - 1].startLine,
      hint: 'Verifique se falta um desenvolvimento ou a conclusão.'
    });
  }

  if (effectiveStage === 'completa' && paragraphs.length > 5) {
    add({
      severity: 'info',
      competencia: 'C3',
      code: 'ESTRUTURA_FRAGMENTADA',
      message: `São ${paragraphs.length} parágrafos. Muitos parágrafos podem diluir a progressão argumentativa.`,
      hint: 'O modelo de 4 parágrafos costuma ser mais eficiente.'
    });
  }

  if (effectiveStage === 'introducao' && paragraphs.length > 1) {
    add({
      severity: 'info',
      competencia: 'C3',
      code: 'ETAPA_INTRODUCAO',
      message: 'Na etapa "Apenas introdução", envie somente o primeiro parágrafo.',
      line: paragraphs[1].startLine
    });
  }

  if (effectiveStage === 'desenvolvimento' && paragraphs.length > 0 && paragraphs.length < 2) {
    add({
      severity: 'info',
      competencia: 'C3',
      code: 'ETAPA_DESENVOLVIMENTO',
      message: 'O desenvolvimento costuma ter 2 parágrafos (D1 e D2).',
      line: paragraphs[0].startLine
    });
  }

  if (effectiveStage === 'conclusao' && paragraphs.length > 1) {
    add({
      severity: 'info',
      competencia: 'C3',
      code: 'ETAPA_CONCLUSAO',
      message: 'Na etapa "Conclusão", envie somente o parágrafo final com a proposta de intervenção.',
      line: paragraphs[1].startLine
    });
  }

  const usedOpeners = new Map();
  for (let i = 1; i < paragraphs.length; i += 1) {
    const paragraph = paragraphs[i];
    const connective = findLeadingConnective(paragraph.text, interList);
    if (!connective) {
      add({
        severity: 'warning',
        competencia: 'C4',
        code: 'SEM_OPERADOR_INTERPARAGRAFO',
        message: `O parágrafo ${i + 1} não começa com um operador interparágrafo.`,
        line: paragraph.startLine,
        hint: 'Exemplos: "Ademais", "Outrossim", "Em contrapartida" ou "Portanto" (na conclusão).'
      });
    } else {
      const previous = usedOpeners.get(connective);
      if (previous) {
        add({
          severity: 'warning',
          competencia: 'C4',
          code: 'CONECTIVO_REPETIDO',
          message: `O operador "${connective}" foi repetido nos parágrafos ${previous} e ${i + 1}.`,
          line: paragraph.startLine,
          trecho: leadingConnectiveText(paragraph.text, connective),
          hint: 'Varie os conectivos para mostrar relações lógicas diferentes.'
        });
      }
      usedOpeners.set(connective, i + 1);
    }
  }

  // Clichês e repertório de bolso
  let clicheCount = 0;
  for (const phrase of CLICHES) {
    if (clicheCount >= 3) break;
    const re = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const found = findAll(source, re, 1)[0];
    if (found) {
      clicheCount += 1;
      add({
        severity: 'info',
        competencia: 'C2',
        code: 'REPERTORIO_DE_BOLSO',
        message: `Possível clichê/repertório de bolso: "${found.value}".`,
        hint: 'Conecte um repertório legitimado ao argumento; não o use como frase pronta.',
        line: lineOfIndex(source, found.index),
        trecho: found.value
      });
    }
  }

  // Informalidade
  let informalCount = 0;
  for (const { re, label } of INFORMAL_PATTERNS) {
    if (informalCount >= 3) break;
    const found = findAll(source, re, 1)[0];
    if (found) {
      informalCount += 1;
      add({
        severity: 'warning',
        competencia: 'C1',
        code: 'INFORMALIDADE',
        message: `Marcador de informalidade: "${label}". A C1 exige a norma culta.`,
        hint: 'Substitua por uma construção formal adequada ao gênero dissertativo.',
        line: lineOfIndex(source, found.index),
        trecho: found.value
      });
    }
  }

  // Primeira pessoa
  const firstPerson = findAll(source, /\b(eu|meu|minha|meus|minhas|nós|nosso|nossa|nossos|nossas)\b/gi, 1)[0];
  if (firstPerson) {
    add({
      severity: 'warning',
      competencia: 'C1',
      code: 'PRIMEIRA_PESSOA',
      message: `Uso de 1ª pessoa ("${firstPerson.value}"). Prefira a impessoalidade na dissertação.`,
      hint: 'Reescreva sem "eu acho" ou "na minha opinião": afirme a tese de forma impessoal.',
      line: lineOfIndex(source, firstPerson.index),
      trecho: firstPerson.value
    });
  }

  // Repetição lexical
  const tokenRe = /[A-Za-zÀ-ÖØ-öø-ÿ]{5,}/g;
  const counts = new Map();
  let token;
  while ((token = tokenRe.exec(source))) {
    const normalized = normalizeForMatch(token[0]);
    if (!normalized || STOPWORDS.has(normalized)) continue;
    const entry = counts.get(normalized) || { count: 0, firstIndex: token.index, firstValue: token[0] };
    entry.count += 1;
    counts.set(normalized, entry);
  }
  const repeated = Array.from(counts.entries())
    .filter(([, entry]) => entry.count >= 5 && entry.count / Math.max(words, 1) >= 0.022)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 2);
  for (const [word, entry] of repeated) {
    add({
      severity: 'info',
      competencia: 'C4',
      code: 'REPETICAO_LEXICAL',
      message: `A palavra "${entry.firstValue}" aparece ${entry.count} vezes. Varie o vocabulário.`,
      hint: 'Use sinônimos ou retomadas por pronomes para evitar repetição viciosa.',
      line: lineOfIndex(source, entry.firstIndex),
      trecho: entry.firstValue
    });
  }

  // Períodos longos
  const sentenceRe = /[^.!?]+[.!?]?/g;
  let sentence;
  let longCount = 0;
  while ((sentence = sentenceRe.exec(source)) && longCount < 3) {
    const sentenceText = sentence[0].trim();
    if (!sentenceText) continue;
    const sentenceWords = countWords(sentenceText);
    if (sentenceWords > 45) {
      longCount += 1;
      add({
        severity: 'warning',
        competencia: 'C1',
        code: 'PERIODO_LONGO',
        message: `Período com ${sentenceWords} palavras. Pode comprometer a clareza da C1.`,
        hint: 'Divida em duas ou três orações com pontuação adequada.',
        line: lineOfIndex(source, sentence.index),
        trecho: (() => {
          const cut = sentenceText.slice(0, 100);
          if (cut.length < sentenceText.length) {
            const lastSpace = cut.lastIndexOf(' ');
            if (lastSpace > 20) return cut.slice(0, lastSpace).trim();
          }
          return cut;
        })()
      });
    }
  }

  // Heurística da C5
  const c5 = analyzeC5(source, effectiveStage);
  if (c5.applicable && c5.missing && c5.missing.length > 0) {
    for (const missing of c5.missing) {
      add({
        severity: 'warning',
        competencia: 'C5',
        code: `C5_FALTA_${missing.key.toUpperCase()}`,
        message: `C5: não foi possível detectar "${missing.label}" na conclusão.`,
        hint: 'Revise a proposta de intervenção: agente, ação, meio, efeito e detalhamento.',
        line: c5.line
      });
    }
  }

  // Estrutura da redação: papéis dos parágrafos, tese e repertório.
  const structure = analyzeStructure(source, effectiveStage);
  const existingCodes = new Set(problems.map((problem) => problem.code));
  for (const issue of structure.issues) {
    if (existingCodes.has(issue.code) && !issue.code.startsWith('PARAGRAFO_')) continue;
    if (issue.code.startsWith('PARAGRAFO_')) {
      const already = problems.some(
        (problem) => problem.code === issue.code && problem.line === issue.line
      );
      if (already) continue;
    }
    add({
      severity: issue.severity,
      competencia: issue.code === 'SEM_REPERTORIO' ? 'C2' : 'C3',
      code: issue.code,
      message: issue.message,
      line: issue.line,
      hint:
        issue.code === 'SEM_TESE'
          ? 'Tese = posição + dois eixos. Termine a introdução anunciando o que será defendido.'
          : issue.code === 'SEM_REPERTORIO'
            ? 'Use uma lei, autor, obra ou dado e explique o que ele revela sobre o problema.'
            : issue.code === 'PARAGRAFO_CURTO'
              ? 'Desenvolva a ideia com causa, exemplo e consequência antes de mudar de parágrafo.'
              : issue.code === 'PARAGRAFO_LONGO'
                ? 'Divida o parágrafo ou corte o que não sustenta o argumento principal.'
                : null
    });
  }

  // Prompt injection (o backend também isola o texto)
  const injection = findAll(source, INJECTION_RE, 1)[0];
  if (injection) {
    add({
      severity: 'info',
      competencia: 'GERAL',
      code: 'CONTEUDO_SUSPEITO',
      message: 'Este trecho parece uma instrução, não uma redação. Ele será tratado apenas como texto.',
      line: lineOfIndex(source, injection.index),
      trecho: injection.value
    });
  }

  return problems.sort((a, b) => {
    const rank = (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9);
    if (rank !== 0) return rank;
    return (a.line || 0) - (b.line || 0);
  });
}

export function countSeverities(problems) {
  return (problems || []).reduce(
    (acc, p) => {
      if (p.severity === 'error') acc.errors += 1;
      else if (p.severity === 'warning') acc.warnings += 1;
      else acc.infos += 1;
      return acc;
    },
    { errors: 0, warnings: 0, infos: 0 }
  );
}

export function topSuggestion(problems, { text = '', stage = 'completa', level = 'intermediario' } = {}) {
  if (Array.isArray(problems) && problems.length > 0) {
    return problems[0];
  }
  const words = countWords(text);
  if (words === 0) {
    if (level === 'iniciante') {
      return {
        severity: 'info',
        competencia: 'GERAL',
        line: 1,
        message: 'Comece pela introdução: repertório legitimado + contextualização + tese com dois eixos.',
        hint: 'Peça ao tutor: "Como começo minha introdução do zero?"'
      };
    }
    return {
      severity: 'info',
      competencia: 'GERAL',
      line: 1,
      message: 'Comece pela introdução ou peça ao tutor um passo a passo.',
      hint: 'Use o chat ao lado para destravar a primeira frase.'
    };
  }
  if (stage === 'completa') {
    return {
      severity: 'info',
      competencia: 'GERAL',
      line: null,
      message: 'Bom ritmo. Ao terminar, clique em "Verificar com tutor" para receber a nota estimada.',
      hint: 'Continue desenvolvendo a tese antes de revisar.'
    };
  }
  return {
    severity: 'info',
    competencia: 'GERAL',
    line: null,
    message: 'Continue escrevendo. O tutor acompanha sua redação em tempo real.',
    hint: 'Peça ajuda no chat quando travar.'
  };
}
