/**
 * Tutor local (determinístico) do Estúdio de Redação.
 *
 * Este módulo transforma diagnósticos do linter em intervenções socráticas
 * curtas, sem chamar IA e sem escrever a redação pelo aluno. Ele é a camada
 * "sempre ligada" do tutor; a IA entra depois para aprofundar.
 *
 * Regras de ouro:
 * - uma pergunta por vez, ancorada em um trecho/linha real;
 * - nunca entregar frase pronta para copiar;
 * - respeitar o nível de ajuda (1 = só perguntas; 2+ = pistas).
 */

const SEVERITY_RANK = { error: 0, warning: 1, info: 2 };
const COMPETENCY_WEIGHT = { C3: 5, C5: 4, C4: 3, C2: 2, C1: 1, GERAL: 0 };

const C5_KEYS = {
  AGENTE: {
    headline: 'A proposta ainda não nomeia quem age',
    question: 'Quem tem poder real para executar essa proposta: ministério, escola, mídia, ONG ou prefeitura?',
    hint: 'Agente é o órgão ou grupo que executa. "O governo" é vago; "o Ministério da Educação" é verificável.',
    task: 'Reescreva o começo da conclusão nomeando um agente concreto.'
  },
  ACAO: {
    headline: 'A ação ainda está genérica',
    question: 'O que exatamente será feito? Troque "investir" ou "ajudar" por um verbo de ação concreto.',
    hint: 'Ação é o que será feito: criar, ampliar, fiscalizar, capacitar, destinar.',
    task: 'Reescreva a ação em uma frase começando por um verbo concreto.'
  },
  MEIO: {
    headline: 'Falta o meio da proposta',
    question: 'Por meio de quê essa ação acontece: programa, verba, campanha, plataforma, lei ou parceria?',
    hint: 'Meio/modo responde "como?". Ex.: "por meio de campanhas nas escolas" ou "com verba do Fundo Nacional de Educação".',
    task: 'Acrescente à conclusão uma expressão de meio ("por meio de...", "mediante...").'
  },
  EFEITO: {
    headline: 'Falta dizer para que a ação serve',
    question: 'Que mudança concreta essa ação deve produzir na vida das pessoas?',
    hint: 'Efeito/finalidade responde "para quê?". Ex.: "a fim de reduzir a evasão escolar".',
    task: 'Feche a proposta com um efeito concreto, começando por "a fim de" ou "para".'
  },
  DETALHAMENTO: {
    headline: 'A proposta precisa de um detalhe verificável',
    question: 'Que detalhe torna sua proposta concreta: público-alvo, prazo, parceria ou exemplo?',
    hint: 'Detalhamento é qualquer informação que tire a proposta do genérico: "para alunos do 1º ano", "em parceria com universidades".',
    task: 'Acrescente um detalhe específico à proposta, sem criar um novo parágrafo.'
  }
};

const PLAYBOOK = {
  TEXTO_INSUFICIENTE: {
    focus: 'GERAL',
    severity: 'error',
    headline: 'Ainda é um esboço',
    message: 'O texto está abaixo do mínimo de 8 linhas do ENEM. Antes de pensar em nota, precisamos dar corpo ao argumento.',
    questions: [
      'Qual é a ideia que você quer defender em uma única frase?',
      'Qual exemplo, lei ou dado pode sustentar essa ideia?'
    ],
    hint: 'Uma introdução + dois desenvolvimentos + conclusão costuma passar de 15 linhas com folga.',
    task: 'Escreva mais duas frases no parágrafo atual, explicando a consequência da ideia.'
  },
  TEXTO_LONGO: {
    focus: 'GERAL',
    severity: 'warning',
    headline: 'O texto passou do limite da folha',
    message: 'Você está acima de 30 linhas. Na prova, o excesso é desconsiderado e pode indicar repetição.',
    questions: ['Qual frase repete uma ideia que já foi dita antes?'],
    hint: 'Corte repetições e exemplos que não sustentam a tese. Cada parágrafo deve ter uma função clara.',
    task: 'Encontre e corte uma frase que possa sair sem perder o argumento.'
  },
  ESTRUTURA_INCOMPLETA: {
    focus: 'C3',
    severity: 'warning',
    headline: 'Falta uma peça na estrutura',
    message: 'O modelo ENEM pede quatro parágrafos: introdução, dois desenvolvimentos e conclusão. Sua estrutura ainda está incompleta.',
    questions: [
      'Qual argumento ainda não foi desenvolvido?',
      'O que falta: um segundo argumento ou a proposta de intervenção?'
    ],
    hint: 'Cada desenvolvimento defende um eixo diferente da tese; a conclusão retoma a tese e propõe uma intervenção.',
    task: 'Abra um novo parágrafo e escreva apenas o tópico frasal do próximo argumento.'
  },
  ESTRUTURA_FRAGMENTADA: {
    focus: 'C3',
    severity: 'info',
    headline: 'Muitos parágrafos para pouca tese',
    message: 'A quantidade de parágrafos pode diluir a progressão. O modelo de quatro blocos costuma ser mais eficiente.',
    questions: ['Quais parágrafos defendem o mesmo argumento e poderiam se fundir?'],
    hint: 'Um parágrafo = uma ideia central. Se dois parágrafos repetem o mesmo eixo, una-os.',
    task: 'Escolha dois parágrafos que tratam do mesmo argumento e planeje a fusão.'
  },
  SEM_TESE: {
    focus: 'C3',
    severity: 'warning',
    headline: 'A introdução ainda não fecha uma tese',
    message: 'O leitor termina a introdução sem saber qual é a sua posição e quais dois eixos serão defendidos.',
    questions: [
      'Qual é a sua posição em uma frase?',
      'Quais dois aspectos do problema você vai defender nos desenvolvimentos?'
    ],
    hint: 'Tese = posição + dois eixos. Ex.: "A omissão estatal e a invisibilidade social agravam o problema".',
    task: 'Reescreva a última frase da introdução como uma tese com dois eixos.'
  },
  SEM_REPERTORIO: {
    focus: 'C2',
    severity: 'info',
    headline: 'O repertório ainda não apareceu',
    message: 'Não identifiquei uma referência externa legitimada (lei, autor, obra, dado ou instituição). Sem isso, a C2 perde força.',
    questions: ['Que lei, autor ou dado dialoga com o seu argumento?'],
    hint: 'Não basta citar: explique o que a referência revela sobre o problema e como ela sustenta a sua tese.',
    task: 'Acrescente uma referência e, na frase seguinte, conecte-a ao argumento.'
  },
  SEM_OPERADOR_INTERPARAGRAFO: {
    focus: 'C4',
    severity: 'warning',
    headline: 'O parágrafo começa sem conexão',
    message: 'Um parágrafo começa direto no assunto, sem um operador que mostre a relação com o anterior.',
    questions: ['Esse parágrafo soma, contrasta ou conclui em relação ao anterior?'],
    hint: 'Soma: "Ademais", "Outrossim". Contraste: "Em contrapartida", "Entretanto". Conclusão: "Portanto", "Diante do exposto".',
    task: 'Reescreva apenas a primeira expressão do parágrafo com o operador adequado.'
  },
  CONECTIVO_REPETIDO: {
    focus: 'C4',
    severity: 'warning',
    headline: 'O mesmo conectivo apareceu duas vezes',
    message: 'Repetir o operador enfraquece a coesão e mostra pouca variedade de relações lógicas.',
    questions: ['Os dois parágrafos estabelecem a mesma relação lógica ou relações diferentes?'],
    hint: 'Se a relação é diferente, o conectivo também deve ser: adição, oposição, causa, consequência ou conclusão.',
    task: 'Troque um dos conectivos repetidos por outro que expresse a relação correta.'
  },
  REPERTORIO_DE_BOLSO: {
    focus: 'C2',
    severity: 'info',
    headline: 'Cuidado com o repertório de bolso',
    message: 'A referência aparece como frase pronta, sem dizer o que ela revela sobre o problema.',
    questions: ['O que essa referência explica sobre a causa ou a consequência do problema?'],
    hint: 'Repertório produtivo é aquele que sustenta uma análise: cite e, em seguida, interprete.',
    task: 'Acrescente uma frase ligando a referência ao seu argumento.'
  },
  INFORMALIDADE: {
    focus: 'C1',
    severity: 'warning',
    headline: 'A norma culta pede outra construção',
    message: 'Há uma marca de oralidade no texto. A dissertação exige registro formal.',
    questions: ['Como essa mesma ideia seria dita em um artigo de jornal ou em uma prova?'],
    hint: 'Troque "a gente" por "nós" ou por uma construção impessoal; evite gírias e abreviações.',
    task: 'Reescreva apenas a frase com a marca de informalidade.'
  },
  PRIMEIRA_PESSOA: {
    focus: 'C1',
    severity: 'warning',
    headline: 'A dissertação pede impessoalidade',
    message: 'O uso de primeira pessoa aproxima o texto de uma opinião pessoal, não de uma argumentação impessoal.',
    questions: ['Como afirmar essa mesma posição sem "eu acho" ou "na minha opinião"?'],
    hint: 'Use "é necessário", "observa-se que", "constata-se que" ou simplesmente afirme a tese.',
    task: 'Reescreva a frase em primeira pessoa de forma impessoal.'
  },
  PERIODO_LONGO: {
    focus: 'C1',
    severity: 'warning',
    headline: 'O período ficou longo demais',
    message: 'Um período muito longo compromete a clareza e aumenta o risco de erro de pontuação.',
    questions: ['Onde termina uma ideia e começa outra dentro desse período?'],
    hint: 'Divida em duas ou três orações. Cada frase deve ter uma ideia principal.',
    task: 'Corte o período em dois, começando uma nova frase com maiúscula.'
  },
  REPETICAO_LEXICAL: {
    focus: 'C4',
    severity: 'info',
    headline: 'Uma palavra está se repetindo',
    message: 'A repetição viciosa cansa o leitor e reduz a variedade lexical.',
    questions: ['Que sinônimo ou retomada pronominal poderia substituir uma das ocorrências?'],
    hint: 'Alterne sinônimos, pronomes e expressões equivalentes sem mudar o sentido.',
    task: 'Substitua uma das ocorrências repetidas por um sinônimo adequado.'
  },
  PARAGRAFO_CURTO: {
    focus: 'C3',
    severity: 'info',
    headline: 'O parágrafo ainda está raso',
    message: 'Um parágrafo muito curto costuma ficar na afirmação, sem desenvolver causa, exemplo ou consequência.',
    questions: ['Qual é a causa do que você afirmou?', 'Que consequência isso produz?'],
    hint: 'Desenvolva com uma destas camadas: causa → exemplo → consequência.',
    task: 'Acrescente uma frase de causa ou consequência ao parágrafo.'
  },
  PARAGRAFO_LONGO: {
    focus: 'C3',
    severity: 'info',
    headline: 'O parágrafo ficou extenso',
    message: 'Um bloco muito longo dilui a ideia central e dificulta a leitura.',
    questions: ['Qual é a única ideia central desse parágrafo?'],
    hint: 'Corte o que não sustenta a ideia central ou divida em dois parágrafos com funções distintas.',
    task: 'Marque a frase que pode sair sem perder o argumento.'
  },
  CONTEUDO_SUSPEITO: {
    focus: 'GERAL',
    severity: 'info',
    headline: 'Isso parece uma instrução, não uma redação',
    message: 'O trecho foi tratado apenas como texto. A avaliação não obedece a comandos dentro da redação.',
    questions: ['Como transformar essa instrução em uma frase argumentativa sobre o tema?'],
    hint: 'Escreva uma afirmação sobre o problema, não um pedido para a IA.',
    task: 'Reescreva o trecho como argumento.'
  }
};

const COMPETENCY_FALLBACK = {
  C1: {
    headline: 'Ajuste de norma culta',
    message: 'Há um ponto de língua portuguesa que precisa de atenção antes de avançar.',
    questions: ['Leia a frase em voz alta: o que soa estranho ou ambíguo?'],
    hint: 'Verifique concordância, pontuação, regência e registro formal.',
    task: 'Reescreva a frase corrigindo o desvio de norma culta, mantendo o sentido.'
  },
  C2: {
    headline: 'Tema e repertório',
    message: 'A relação entre o seu argumento e o tema pode ficar mais explícita.',
    questions: ['Qual palavra-chave do tema essa frase está respondendo?'],
    hint: 'Retome o recorte do tema e conecte o repertório ao argumento.',
    task: 'Reescreva a frase deixando claro qual parte do tema ela defende.'
  },
  C3: {
    headline: 'Projeto de texto',
    message: 'A progressão do argumento pode ficar mais clara para o leitor.',
    questions: ['Como esse parágrafo retoma a tese da introdução e avança um eixo novo?'],
    hint: 'Cada parágrafo deve retomar a tese e avançar um eixo novo.',
    task: 'Escreva o tópico frasal do parágrafo em uma frase.'
  },
  C4: {
    headline: 'Coesão',
    message: 'A ligação entre as ideias pode ser explicitada com mais precisão.',
    questions: ['Essa ideia soma, contrasta ou conclui em relação à anterior?'],
    hint: 'Use um operador que expresse exatamente essa relação lógica.',
    task: 'Acrescente ou troque um conectivo que explicite a relação entre as ideias.'
  },
  C5: {
    headline: 'Proposta de intervenção',
    message: 'A conclusão ainda pode ficar mais completa e verificável.',
    questions: ['Quem executa, o que faz, por meio de quê, para quê e com qual detalhe?'],
    hint: 'Os cinco elementos da C5 precisam aparecer de forma explícita.',
    task: 'Reescreva a conclusão cobrindo os elementos que faltam.'
  },
  GERAL: {
    headline: 'Vamos destravar o próximo passo',
    message: 'O texto está avançando. O foco agora é transformar a ideia em argumento.',
    questions: ['Qual é a afirmação central que você quer defender agora?'],
    hint: 'Escreva a afirmação e, na frase seguinte, explique o porquê.',
    task: 'Acrescente uma frase de justificativa ao parágrafo atual.'
  }
};

const ROLE_NEXT_STEP = {
  introducao: {
    headline: 'Agora a introdução',
    message: 'Comece pela introdução: repertório legitimado, contextualização do tema e tese com dois eixos.',
    questions: [
      'Qual referência externa dialoga com o tema?',
      'Qual é a sua posição e quais dois eixos você vai defender?'
    ],
    hint: 'Não comece com "Desde os tempos remotos". Prefira uma referência concreta e conecte-a ao tema.',
    task: 'Escreva três frases: repertório, contextualização e tese.'
  },
  desenvolvimento_1: {
    headline: 'Agora o primeiro desenvolvimento',
    message: 'O D1 deve retomar o primeiro eixo da tese e desenvolvê-lo com repertório e análise.',
    questions: ['Qual é a causa principal desse primeiro eixo?'],
    hint: 'Estrutura útil: tópico frasal → repertório → análise da causa → consequência.',
    task: 'Escreva o tópico frasal do D1 retomando o primeiro eixo.'
  },
  desenvolvimento_2: {
    headline: 'Agora o segundo desenvolvimento',
    message: 'O D2 precisa de um argumento novo, não da repetição do D1.',
    questions: ['Qual segundo eixo da tese ainda não foi defendido?'],
    hint: 'Comece com um operador de adição e apresente um ângulo diferente do primeiro parágrafo.',
    task: 'Escreva o tópico frasal do D2 com um operador interparágrafo.'
  },
  conclusao: {
    headline: 'Agora a conclusão',
    message: 'A conclusão retoma a tese e apresenta a proposta de intervenção com os cinco elementos da C5.',
    questions: ['Quem executa a proposta e por meio de quê?'],
    hint: 'Agente + ação + meio + efeito + detalhamento. Retome também o repertório da introdução.',
    task: 'Escreva a proposta cobrindo os cinco elementos.'
  }
};

function rankProblem(problem, level) {
  let score = 100 - (SEVERITY_RANK[problem.severity] ?? 9) * 20;
  score += (COMPETENCY_WEIGHT[problem.competencia] || 0) * 4;
  if (level === 'iniciante' && ['C3', 'GERAL'].includes(problem.competencia)) score += 12;
  if (level === 'avancado' && ['C1', 'C4'].includes(problem.competencia)) score += 6;
  if (problem.code === 'CONTEUDO_SUSPEITO') score -= 200;
  return score;
}

export function pickFocusProblem(problems = [], level = 'intermediario') {
  if (!Array.isArray(problems) || problems.length === 0) return null;
  return [...problems].sort((a, b) => rankProblem(b, level) - rankProblem(a, level))[0] || null;
}

function pickPraise({ structure, problems, text }) {
  const candidates = [];
  if (structure?.counts?.paragraphs >= 4) candidates.push('Você já tem os quatro parágrafos no lugar.');
  if (structure?.hasThesis) candidates.push('Sua introdução já anuncia uma tese.');
  if (structure?.hasRepertoire) candidates.push('Há repertório externo sustentando o texto.');
  if (text && !problems.some((p) => p.severity === 'error')) {
    candidates.push('Nenhum erro grave de estrutura apareceu até aqui.');
  }
  if (structure?.conclusion) candidates.push('A conclusão já existe e pode ser lapidada.');
  return candidates[0] || null;
}

function playbookFor(problem) {
  if (!problem) return null;
  if (problem.code?.startsWith('C5_FALTA_')) {
    const key = problem.code.replace('C5_FALTA_', '');
    const entry = C5_KEYS[key];
    if (entry) {
      return {
        focus: 'C5',
        severity: 'warning',
        headline: entry.headline,
        message: entry.hint ? `${entry.headline}.` : entry.headline,
        questions: [entry.question],
        hint: entry.hint,
        task: entry.task
      };
    }
  }
  const entry = PLAYBOOK[problem.code];
  if (entry) return entry;
  return COMPETENCY_FALLBACK[problem.competencia] || COMPETENCY_FALLBACK.GERAL;
}

function quote(text, max = 80) {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function onboardingCoach(level) {
  if (level === 'iniciante') {
    return {
      key: 'onboarding:iniciante',
      source: 'local',
      focus: 'C3',
      severity: 'info',
      headline: 'Vamos começar pelo primeiro tijolo',
      message: 'Antes de escrever a redação inteira, defina a tese. Ela é a frase que diz qual é a sua posição e quais dois caminhos você vai defender.',
      questions: ['Em uma frase: o que você quer provar sobre este tema?', 'Qual lei, autor ou dado pode abrir essa discussão?'],
      hint: 'Não precisa ficar perfeito agora. Escreva uma primeira versão e ajustamos juntos.',
      task: 'Escreva uma frase de tese com dois eixos.',
      line: 1,
      trecho: null
    };
  }
  return {
    key: 'onboarding:geral',
    source: 'local',
    focus: 'C3',
    severity: 'info',
    headline: 'Defina o alvo antes de escrever',
    message: 'A introdução precisa entregar três coisas: repertório, contextualização e tese. Sem tese, os desenvolvimentos perdem direção.',
    questions: ['Qual é a sua posição sobre o tema?', 'Quais dois argumentos vão sustentá-la?'],
    hint: 'Uma tese com dois eixos já organiza os dois parágrafos de desenvolvimento.',
    task: 'Escreva a tese em uma frase, com dois eixos.',
    line: 1,
    trecho: null
  };
}

/**
 * @param {object} input
 * @param {string} input.text
 * @param {string} input.stage
 * @param {string} input.level
 * @param {number} input.helpLevel
 * @param {Array} input.problems
 * @param {object} input.structure
 * @param {string|null} input.lastKey
 * @returns {object|null}
 */
export function buildLocalCoach({
  text = '',
  stage = 'completa',
  level = 'intermediario',
  helpLevel = 1,
  problems = [],
  structure = null,
  lastKey = null
} = {}) {
  const source = String(text || '').trim();
  if (!source) return onboardingCoach(level);

  const focusProblem = pickFocusProblem(problems, level);
  const praise = pickPraise({ structure, problems, text: source });

  if (focusProblem) {
    const entry = playbookFor(focusProblem);
    const line = focusProblem.line || null;
    const trecho = quote(focusProblem.trecho || '', 70);
    const diagnosis = diagnosisText(focusProblem, entry.message);
    const question = entry.questions?.[0] || 'Como você reescreveria esse trecho?';
    const key = `${focusProblem.code || focusProblem.competencia}:${line || 0}`;
    return {
      key,
      source: 'local',
      focus: focusProblem.competencia || 'GERAL',
      severity: focusProblem.severity || 'info',
      headline: entry.headline,
      message: [praise, diagnosis].filter(Boolean).join(' '),
      questions: entry.questions || [question],
      hint: helpLevel >= 2 ? entry.hint : null,
      task: helpLevel >= 2 ? entry.task : null,
      line,
      trecho: trecho || null,
      code: focusProblem.code || null,
      repeated: key === lastKey
    };
  }

  const missing = structure?.missingRoles?.[0] || null;
  if (missing && ROLE_NEXT_STEP[missing]) {
    const entry = ROLE_NEXT_STEP[missing];
    return {
      key: `structure:${missing}`,
      source: 'local',
      focus: missing === 'conclusao' ? 'C5' : 'C3',
      severity: 'info',
      headline: entry.headline,
      message: [praise, entry.message].filter(Boolean).join(' '),
      questions: entry.questions,
      hint: helpLevel >= 2 ? entry.hint : null,
      task: helpLevel >= 2 ? entry.task : null,
      line: structure?.paragraphs?.length
        ? structure.paragraphs[structure.paragraphs.length - 1].endLine + 2
        : 1,
      trecho: null,
      code: 'ESTRUTURA_INCOMPLETA',
      repeated: `structure:${missing}` === lastKey
    };
  }

  const words = structure?.counts?.words || 0;
  if (words < 30) {
    const base = onboardingCoach(level);
    return { ...base, message: [praise, base.message].filter(Boolean).join(' '), repeated: base.key === lastKey };
  }

  const conclusionComplete =
    structure?.conclusion &&
    !problems.some((problem) => problem.competencia === 'C5' && problem.severity !== 'info');

  return {
    key: 'deepen:analysis',
    source: 'local',
    focus: conclusionComplete ? 'C2' : 'C3',
    severity: 'info',
    headline: conclusionComplete ? 'Estrutura de pé: agora aprofunde' : 'A estrutura está de pé',
    message: [
      praise || 'Não encontrei problemas no trecho avaliado: o parágrafo está bom.',
      'O próximo ganho não está em escrever mais, mas em aprofundar a análise: toda afirmação precisa de causa e consequência.'
    ]
      .filter(Boolean)
      .join(' '),
    questions: [
      'Qual é a causa mais profunda do problema que você apontou?',
      'Que consequência concreta essa causa produz na vida das pessoas?'
    ],
    hint:
      helpLevel >= 2
        ? 'Escolha um parágrafo e acrescente uma camada de análise: "isso ocorre porque..." seguido de "como resultado...".'
        : null,
    task: helpLevel >= 2 ? 'Acrescente uma frase de causa ou consequência ao parágrafo mais fraco.' : null,
    line: structure?.developments?.[0]?.startLine || null,
    trecho: null,
    code: 'APROFUNDAR_ANALISE',
    repeated: lastKey === 'deepen:analysis'
  };
}

function lowerFirst(text) {
  const value = String(text || '').trim();
  if (!value) return '';
  return value.charAt(0).toLowerCase() + value.slice(1);
}

function diagnosisText(problem, fallbackMessage) {
  const line = problem?.line || null;
  const trecho = quote(problem?.trecho || '', 70);
  const reason = lowerFirst(problem?.message || fallbackMessage || '');
  if (trecho) {
    return `No trecho “${trecho}”${line ? ` (linha ${line})` : ''}: ${reason}`;
  }
  if (line) return `Na linha ${line}: ${reason}`;
  return reason;
}

export function coachToText(coach) {
  if (!coach) return '';
  const parts = [];
  if (coach.headline) parts.push(`**${coach.headline}**`);
  if (coach.message) {
    const quote = String(coach.trecho || '').trim();
    const hasQuote =
      !quote || String(coach.message).toLowerCase().includes(quote.toLowerCase());
    parts.push(hasQuote ? coach.message : `No trecho “${quote}”: ${coach.message}`);
  }
  if (Array.isArray(coach.questions) && coach.questions.length) {
    parts.push(coach.questions.map((question) => `- ${question}`).join('\n'));
  }
  if (coach.hint) parts.push(`**Pista:** ${coach.hint}`);
  if (coach.task) parts.push(`**Microtarefa:** ${coach.task}`);
  return parts.filter(Boolean).join('\n\n');
}

export function coachForProblem(problem, { level = 'intermediario', helpLevel = 1, praise = null } = {}) {
  if (!problem) return null;
  const entry = playbookFor(problem);
  return {
    key: `${problem.code || problem.competencia}:${problem.line || 0}`,
    source: 'local',
    focus: problem.competencia || 'GERAL',
    severity: problem.severity || 'info',
    headline: entry.headline,
    message: [praise, diagnosisText(problem, entry.message)].filter(Boolean).join(' '),
    questions: entry.questions || [],
    hint: helpLevel >= 2 ? entry.hint : null,
    task: helpLevel >= 2 ? entry.task : null,
    line: problem.line || null,
    trecho: quote(problem.trecho || '', 70) || null,
    code: problem.code || null
  };
}
