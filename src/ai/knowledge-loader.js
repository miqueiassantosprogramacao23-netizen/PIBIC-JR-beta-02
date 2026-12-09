import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const KB_DIR = join(__dirname, '../../knowledge-base');

function loadJson(filename) {
  return JSON.parse(readFileSync(join(KB_DIR, filename), 'utf8'));
}

const matriz = loadJson('matriz-inep.json');
const conectivos = loadJson('conectivos-coesao.json');
const repertorios = loadJson('repertorios-tematicos.json');
const redacoes = loadJson('redacoes-nota-1000.json');

export function getMatriz() {
  return matriz;
}

export function getConectivos() {
  return conectivos;
}

export function getRepertorios() {
  return repertorios;
}

export function getRedacoes() {
  return redacoes;
}

/**
 * Monta um contexto enxuto para caber com folga no limite de 8.000 TPM do tier gratuito da Groq.
 */
export function buildFocusedContext({ etapa = 'completa', tema = '' } = {}) {
  const criteriosResumo = [
    'C1 (Norma Culta): 200pts = máx. 1 falha sintática + máx. 2 desvios não reincidentes.',
    'C2 (Tema/Repertório): 200pts = tema completo + repertório legitimado, pertinente e produtivo (sem repertório de bolso).',
    'C3 (Projeto de Texto): 200pts = tese clara na introdução antecipando D1 e D2 com argumentação causal.',
    'C4 (Coesão): 200pts = >=2 operadores interparágrafos + >=1 coesivo interno em cada parágrafo.',
    'C5 (Intervenção): 200pts = 5 elementos válidos (Agente, Ação, Meio/Modo, Efeito, Detalhamento) + Direitos Humanos.'
  ].join('\n');

  const referenciaModelo = redacoes.redacoes[0];
  let recorteModelo = '';

  if (etapa === 'introducao') {
    recorteModelo = `Ref. Intro (${referenciaModelo.ano}): ${referenciaModelo.dissecacao.introducao}`;
  } else if (etapa === 'desenvolvimento') {
    recorteModelo = `Ref. D1/D2: ${referenciaModelo.dissecacao.desenvolvimento_1} | ${referenciaModelo.dissecacao.desenvolvimento_2} Conectivos: ${conectivos.interparagrafos.desenvolvimento_2_adicao.slice(0, 4).join(', ')}.`;
  } else if (etapa === 'conclusao') {
    recorteModelo = `Ref. Conclusão: ${referenciaModelo.dissecacao.conclusao}`;
  } else {
    recorteModelo = 'Estrutura 4 parágrafos: Intro (repertório + tese 2 eixos) -> D1 -> D2 -> Conclusão (5 elementos C5 + retomada circular).';
  }

  return {
    temaAtivo: tema || 'Tema livre no modelo ENEM',
    regrasZero: matriz.causas_nota_zero.map((z) => z.nome).join('; '),
    criteriosResumo,
    recorteModelo
  };
}
