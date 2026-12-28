export const VALID_SCORES = Object.freeze([0, 40, 80, 120, 160, 200]);
export const COMPETENCY_KEYS = Object.freeze(['c1', 'c2', 'c3', 'c4', 'c5']);

export function snapToInepScore(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  let closest = VALID_SCORES[0];
  let minDiff = Math.abs(num - closest);
  for (const score of VALID_SCORES) {
    const diff = Math.abs(num - score);
    if (diff < minDiff) {
      minDiff = diff;
      closest = score;
    }
  }
  return closest;
}

export function levelFromPoints(points) {
  return Math.round(snapToInepScore(points) / 40);
}

export function pointsFromLevel(level) {
  const parsed = Number.parseInt(level, 10);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.min(5, parsed)) * 40;
}

/**
 * Aplicabilidade por etapa: em etapas parciais não é honesto somar 1000 pontos.
 * - total: a competência pode ser julgada por inteiro
 * - parcial: dá para avaliar parte, mas a nota não é comparável a uma redação completa
 * - na: não se aplica (ex.: C5 em etapa sem conclusão)
 */
export const STAGE_APPLICABILITY = Object.freeze({
  completa: { c1: 'total', c2: 'total', c3: 'total', c4: 'total', c5: 'total' },
  introducao: { c1: 'parcial', c2: 'parcial', c3: 'parcial', c4: 'parcial', c5: 'na' },
  desenvolvimento: { c1: 'parcial', c2: 'parcial', c3: 'parcial', c4: 'parcial', c5: 'na' },
  conclusao: { c1: 'parcial', c2: 'parcial', c3: 'parcial', c4: 'parcial', c5: 'total' }
});

function countErrorsByCompetency(errors, competency) {
  return (errors || []).filter(
    (error) => String(error.competencia || '').toUpperCase() === competency.toUpperCase()
  );
}

function capC5(points, elementos = {}, direitosHumanosViolados = false) {
  if (direitosHumanosViolados) return 0;
  const present = ['agente', 'acao', 'meio', 'efeito', 'detalhamento'].filter(
    (key) => Boolean(elementos[key])
  );
  const has = (key) => present.includes(key);

  if (!has('agente') || !has('acao')) return Math.min(points, 80);
  if (!has('meio')) return Math.min(points, 120);
  if (!has('efeito') || !has('detalhamento')) return Math.min(points, 160);
  return points;
}

/**
 * Converte classificações em pontos de forma determinística.
 * O modelo pode enviar `nivel_cN` (0..5) ou `nota_cN`; níveis têm prioridade.
 * Depois aplica travas de coerência (C5 incompleta, C4 sem operadores, C1 com erro grave).
 */
export function deriveCompetencyScores({
  metricas = {},
  etapa = 'completa',
  errors = [],
  direitosHumanosViolados = false,
  applicability: applicabilityOverride = null
} = {}) {
  const applicability =
    applicabilityOverride || STAGE_APPLICABILITY[etapa] || STAGE_APPLICABILITY.completa;
  const risk = Boolean(metricas.risco_nota_zero);
  const elementos = metricas.elementos_c5_presentes || {};
  const c1Errors = countErrorsByCompetency(errors, 'C1');
  const c1Grave = c1Errors.some((error) => error.gravidade === 'grave');
  const operadores = Number.parseInt(metricas.operadores_interparagrafos, 10) || 0;

  const resultado = {};
  for (const key of COMPETENCY_KEYS) {
    const status = applicability[key] || 'total';
    const levelPoints = pointsFromLevel(metricas[`nivel_${key}`]);
    const rawPoints = levelPoints == null ? snapToInepScore(metricas[`nota_${key}`]) : levelPoints;
    let points = rawPoints;
    let capReason = null;

    if (key === 'c5' && status !== 'na') {
      const capped = capC5(points, elementos, direitosHumanosViolados);
      if (capped !== points) {
        points = capped;
        capReason = direitosHumanosViolados ? 'direitos_humanos' : 'c5_incompleta';
      }
    }
    if (key === 'c4' && status === 'total' && operadores === 0 && points > 160) {
      points = 160;
      capReason = 'sem_operador_interparagrafo';
    }
    if (key === 'c1' && c1Grave && points > 160) {
      points = 160;
      capReason = 'erro_gramatical_grave';
    }
    if (key === 'c1' && c1Errors.length >= 3 && points > 120) {
      points = 120;
      capReason = 'muitos_desvios_c1';
    }
    if (key === 'c2' && metricas.fuga_tema && points > 0) {
      points = 0;
      capReason = 'fuga_tema';
    }
    if (risk) {
      points = 0;
      capReason = capReason || 'risco_nota_zero';
    }

    const aplicavel = status !== 'na';
    resultado[key] = {
      nota: aplicavel ? snapToInepScore(points) : null,
      nivel: aplicavel ? levelFromPoints(points) : null,
      aplicabilidade: status,
      aplicavel,
      travada_por: capReason
    };
  }

  return resultado;
}

export function computeTotals(scores) {
  let total = 0;
  let maximo = 0;
  const aplicaveis = [];
  const naoAplicaveis = [];
  const parciais = [];

  for (const key of COMPETENCY_KEYS) {
    const entry = scores[key];
    if (!entry) continue;
    if (entry.aplicavel) {
      total += Number(entry.nota) || 0;
      maximo += 200;
      aplicaveis.push(key);
      if (entry.aplicabilidade === 'parcial') parciais.push(key);
    } else {
      naoAplicaveis.push(key);
    }
  }

  return {
    total,
    maximo,
    aplicaveis,
    naoAplicaveis,
    parciais,
    completa: naoAplicaveis.length === 0 && parciais.length === 0
  };
}

/**
 * Faixa de confiança: o pipeline nunca deve vender "960/1000" como exato.
 * Usa a quantidade de evidências e o tamanho do texto como sinal de suporte.
 */
export function confidenceRange(total, maximo, { words = 0, evidenceCount = 0, risk = false } = {}) {
  let level = 'media';
  if (risk || words < 60 || evidenceCount < 2) level = 'baixa';
  else if (words >= 120 && evidenceCount >= 4) level = 'alta';

  const margin = level === 'alta' ? 40 : level === 'media' ? 60 : 80;
  const minimize = Math.max(0, Math.round((total - margin) / 40) * 40);
  const maximize = Math.min(maximo || 1000, Math.round((total + margin) / 40) * 40);

  return {
    confianca: level,
    faixa: { minimo: minimize, maximo: maximize },
    margem: margin
  };
}
