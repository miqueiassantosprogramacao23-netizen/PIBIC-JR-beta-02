/**
 * Console de comandos do Estúdio de Redação ("terminal" adaptado).
 *
 * Comandos são puros: recebem o estado atual e devolvem linhas de saída e,
 * quando necessário, uma ação para a interface executar.
 */

const HELP_LINES = [
  ['ajuda', 'mostra esta lista'],
  ['tema', 'tema e etapa do arquivo atual'],
  ['estrutura', 'mapa dos parágrafos da redação'],
  ['diagnostico', 'problemas prioritários do texto'],
  ['competencia C1', 'critério oficial da competência'],
  ['conectivos', 'operadores interparágrafos disponíveis'],
  ['repertorio', 'repertórios instalados e por eixo'],
  ['meta', 'progresso rumo às 30 linhas e à nota 1000'],
  ['tutor <pergunta>', 'envia a dúvida para o tutor'],
  ['versoes', 'abre o histórico de versões'],
  ['extensoes', 'abre os pacotes de repertório'],
  ['salvar', 'cria um ponto de restauração'],
  ['verificar', 'roda a verificação completa'],
  ['buscar <termo>', 'busca em todas as redações'],
  ['split', 'abre/fecha a comparação lado a lado'],
  ['zen', 'entra/sai do modo foco'],
  ['limpar', 'limpa o console']
];

function line(text, kind = 'info') {
  return { text: String(text), kind };
}

function normalize(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function findCompetency(matriz, raw) {
  const key = normalize(raw).replace(/[^c1-5]/g, '');
  const id = key.startsWith('c') ? key.toUpperCase() : `C${key}`;
  return (matriz?.competencias || []).find((competency) => competency.id === id) || null;
}

function listConnectives(connectives) {
  const groups = connectives?.interparagrafos || {};
  const labels = {
    desenvolvimento_1: 'Abrir D1',
    desenvolvimento_2_adicao: 'Somar no D2',
    desenvolvimento_2_oposicao: 'Contrastar no D2',
    conclusao: 'Concluir'
  };
  const output = [];
  for (const [key, values] of Object.entries(groups)) {
    if (!Array.isArray(values) || values.length === 0) continue;
    output.push(line(`${labels[key] || key}: ${values.slice(0, 6).join(' · ')}`, 'muted'));
  }
  return output;
}

function listRepertoires(repertorios, installedPacks = []) {
  const eixos = repertorios?.eixos || [];
  if (eixos.length === 0) return [line('Nenhum pacote de repertório disponível.', 'warn')];
  const output = [];
  for (const eixo of eixos) {
    const installed = installedPacks.includes(eixo.eixo);
    output.push(line(`${installed ? '●' : '○'} ${eixo.eixo}`, installed ? 'success' : 'muted'));
    for (const item of (eixo.repertorios || []).slice(0, 3)) {
      output.push(line(`   ${item.fonte} — ${item.ideia_central}`, 'info'));
    }
  }
  output.push(line('Instale pacotes na visão Extensões para recebê-los nas sugestões do editor.', 'muted'));
  return output;
}

function structureLines(structure) {
  if (!structure || structure.paragraphs.length === 0) {
    return [line('Nenhum parágrafo ainda. Comece pela introdução.', 'warn')];
  }
  const output = structure.paragraphs.map((paragraph) =>
    line(
      `Ln ${paragraph.startLine}–${paragraph.endLine} · ${paragraph.roleLabel} · ${paragraph.words} palavras · ~${paragraph.estimatedLines} linhas`,
      'info'
    )
  );
  if (structure.missingRoles.length) {
    output.push(line(`Faltam: ${structure.missingRoles.join(', ')}.`, 'warn'));
  } else {
    output.push(line('Estrutura de 4 parágrafos completa.', 'success'));
  }
  return output;
}

function diagnosisLines(problems) {
  if (!problems || problems.length === 0) {
    return [line('Nenhum problema evidente. Continue escrevendo.', 'success')];
  }
  return problems.slice(0, 8).map((problem) =>
    line(
      `[${problem.severity}] ${problem.competencia || 'GERAL'} · ${problem.message}${
        problem.line ? ` (Ln ${problem.line})` : ''
      }`,
      problem.severity === 'error' ? 'error' : problem.severity === 'warning' ? 'warn' : 'info'
    )
  );
}

export function runTerminalCommand(raw, ctx = {}) {
  const input = String(raw || '').trim();
  if (!input) return { output: [], action: null };

  const [commandRaw, ...rest] = input.split(/\s+/);
  const command = normalize(commandRaw);
  const argument = rest.join(' ').trim();
  const {
    essay = null,
    structure = null,
    problems = [],
    connectives = null,
    repertorios = null,
    matriz = null,
    installedPacks = [],
    versions = []
  } = ctx;

  if (['ajuda', 'help', '?', 'comandos'].includes(command)) {
    return {
      output: [
        line('Console do Estúdio de Redação', 'success'),
        ...HELP_LINES.map(([name, description]) => line(`  ${name.padEnd(18)} ${description}`, 'muted'))
      ],
      action: null
    };
  }

  if (command === 'tema') {
    if (!essay) return { output: [line('Nenhum arquivo aberto.', 'warn')], action: null };
    return {
      output: [
        line(`Tema: ${essay.theme || 'Tema livre ENEM'}`, 'success'),
        line(`Etapa: ${essay.stage || 'completa'} · ${essay.fileName || ''}`, 'muted'),
        line(
          `${structure?.counts?.words || 0} palavras · ~${Math.max(
            1,
            Math.ceil((structure?.counts?.words || 0) / 10)
          )} linhas estimadas`,
          'info'
        )
      ],
      action: null
    };
  }

  if (['estrutura', 'outline', 'mapa'].includes(command)) {
    return { output: structureLines(structure), action: null };
  }

  if (['diagnostico', 'problemas', 'diagnostics'].includes(command)) {
    return { output: diagnosisLines(problems), action: null };
  }

  if (['competencia', 'c'].includes(command) || /^c[1-5]$/.test(command)) {
    const competency = findCompetency(matriz, command === 'competencia' || command === 'c' ? argument : command);
    if (!competency) {
      return {
        output: [line('Use: competencia C1, C2, C3, C4 ou C5.', 'warn')],
        action: null
      };
    }
    return {
      output: [
        line(`${competency.id} · ${competency.nome}`, 'success'),
        line(`Foco: ${competency.foco || '—'}`, 'info'),
        line(`Critério 200: ${competency.criterio_200 || '—'}`, 'info'),
        ...(Array.isArray(competency.erros_comuns)
          ? [line(`Erros comuns: ${competency.erros_comuns.join(', ')}`, 'muted')]
          : [])
      ],
      action: null
    };
  }

  if (['conectivos', 'coesao'].includes(command)) {
    return {
      output: [line('Operadores interparágrafos', 'success'), ...listConnectives(connectives)],
      action: null
    };
  }

  if (['repertorio', 'repertorios'].includes(command)) {
    return {
      output: [line('Repertórios por eixo', 'success'), ...listRepertoires(repertorios, installedPacks)],
      action: null
    };
  }

  if (['meta', 'progresso'].includes(command)) {
    const words = structure?.counts?.words || 0;
    const lines = Math.max(0, Math.ceil(words / 10));
    const missing = structure?.missingRoles || [];
    const output = [
      line(`Progresso: ${words} palavras · ~${lines}/30 linhas`, 'info'),
      line(`Parágrafos: ${structure?.counts?.paragraphs || 0}/4`, 'info')
    ];
    if (lines < 8) output.push(line(`Faltam ~${8 - lines} linha(s) para o mínimo do ENEM.`, 'warn'));
    else output.push(line('Mínimo de linhas atingido.', 'success'));
    if (missing.length) output.push(line(`Próximo bloco: ${missing[0]}.`, 'muted'));
    else output.push(line('Estrutura completa: agora aprofunde a análise de cada eixo.', 'success'));
    return { output, action: null };
  }

  if (command === 'tutor') {
    if (!argument) return { output: [line('Use: tutor <sua pergunta>.', 'warn')], action: null };
    return {
      output: [line(`Pergunta enviada ao tutor: ${argument}`, 'success')],
      action: { type: 'chat', question: argument }
    };
  }

  if (['versoes', 'historico', 'history'].includes(command)) {
    return {
      output: [
        line(
          versions.length
            ? `${versions.length} versão(ões) salva(s). Abrindo o histórico.`
            : 'Nenhuma versão salva ainda. Use "salvar" para criar um ponto de restauração.',
          versions.length ? 'success' : 'warn'
        )
      ],
      action: { type: 'history' }
    };
  }

  if (['extensoes', 'extensions', 'pacotes'].includes(command)) {
    return {
      output: [line('Abrindo pacotes de repertório.', 'success')],
      action: { type: 'extensions' }
    };
  }

  if (['salvar', 'save'].includes(command)) {
    return {
      output: [line('Criando ponto de restauração…', 'success')],
      action: { type: 'saveVersion' }
    };
  }

  if (['verificar', 'verify'].includes(command)) {
    return {
      output: [line('Iniciando verificação completa com o tutor…', 'success')],
      action: { type: 'verify' }
    };
  }

  if (['buscar', 'search'].includes(command)) {
    if (!argument) return { output: [line('Use: buscar <termo>.', 'warn')], action: null };
    return {
      output: [line(`Buscando "${argument}" em todas as redações…`, 'success')],
      action: { type: 'search', query: argument }
    };
  }

  if (['split', 'comparar'].includes(command)) {
    return { output: [line('Alternando visualização dividida.', 'success')], action: { type: 'split' } };
  }

  if (['zen', 'foco'].includes(command)) {
    return { output: [line('Alternando modo foco.', 'success')], action: { type: 'zen' } };
  }

  if (['limpar', 'clear', 'cls'].includes(command)) {
    return { output: [], action: { type: 'clear' } };
  }

  if (['sobre', 'about'].includes(command)) {
    return { output: [line('Estúdio de Redação ENEM — IDE de escrita com tutor socrático.', 'success')], action: { type: 'about' } };
  }

  return {
    output: [
      line(`Comando não reconhecido: "${commandRaw}".`, 'error'),
      line('Digite "ajuda" para ver os comandos disponíveis.', 'muted')
    ],
    action: null
  };
}

export function terminalHelpLines() {
  return HELP_LINES;
}
