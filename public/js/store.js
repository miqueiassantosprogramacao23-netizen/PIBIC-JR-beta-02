const STORAGE_KEY = 'tutorEnem.studio.v1';

export const LEVELS = [
  {
    id: 'iniciante',
    label: 'Iniciante',
    short: 'Do zero',
    desc: 'Nunca ou quase nunca escrevi uma redação no modelo ENEM.'
  },
  {
    id: 'intermediario',
    label: 'Intermediário',
    short: 'Praticando',
    desc: 'Já escrevo, mas ainda perco pontos em C2, C3 ou C5.'
  },
  {
    id: 'avancado',
    label: 'Avançado',
    short: 'Rumo a 1000',
    desc: 'Quero lapidar os últimos detalhes para chegar à nota máxima.'
  }
];

export const STAGES = [
  { id: 'completa', label: 'Redação completa', short: 'Completa', hint: '4 parágrafos: introdução, D1, D2 e conclusão.' },
  { id: 'introducao', label: 'Apenas introdução', short: 'Introdução', hint: '1 parágrafo com repertório, contextualização e tese.' },
  { id: 'desenvolvimento', label: 'Desenvolvimento (D1/D2)', short: 'Desenvolvimento', hint: '2 parágrafos argumentativos com repertório produtivo.' },
  { id: 'conclusao', label: 'Conclusão (proposta C5)', short: 'Conclusão', hint: '1 parágrafo com os 5 elementos da intervenção.' }
];

export const DEFAULT_SETTINGS = {
  provider: '',
  model: '',
  liveAi: false,
  liveCoach: true,
  tutorProactive: true,
  editorEngine: 'auto',
  fontSize: 15,
  minimap: true,
  autosave: true,
  recordToSheets: true,
  motivators: '',
  helpLevel: 1,
  panelOpen: true,
  extensions: [],
  wordWrap: true
};

function defaults() {
  return {
    version: 1,
    profile: null,
    settings: { ...DEFAULT_SETTINGS },
    essays: [],
    openEssayIds: [],
    activeEssayId: null,
    openLibraryIds: [],
    activeTabId: null,
    chatByEssay: {},
    ui: { view: 'explorer', sidebarCollapsed: false, chatOpen: true, sidebarWidth: 260, chatWidth: 340, panelHeight: 190, panelCollapsed: true }
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults();
    const parsed = JSON.parse(raw);
    const merged = {
      ...defaults(),
      ...parsed,
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      ui: { ...defaults().ui, ...(parsed.ui || {}) }
    };
    if (!Array.isArray(merged.essays)) merged.essays = [];
    if (!Array.isArray(merged.openEssayIds)) merged.openEssayIds = [];
    if (!Array.isArray(merged.openLibraryIds)) merged.openLibraryIds = [];
    if (merged.activeTabId == null || merged.activeTabId === '') merged.activeTabId = null;
    if (!merged.chatByEssay || typeof merged.chatByEssay !== 'object') merged.chatByEssay = {};
    return merged;
  } catch {
    return defaults();
  }
}

export function saveState(state) {
  try {
    // Limita o histórico de chat para não estourar o localStorage.
    const chatByEssay = {};
    for (const [key, messages] of Object.entries(state.chatByEssay || {})) {
      chatByEssay[key] = Array.isArray(messages) ? messages.slice(-40) : [];
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, chatByEssay }));
    return true;
  } catch (error) {
    console.warn('Não foi possível salvar o estado local:', error);
    return false;
  }
}

export function resetState() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function slugify(text) {
  return String(text || 'redacao')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'redacao';
}

export function uniqueFileName(essays, base, excludeId = null) {
  const used = new Set(
    (essays || [])
      .filter((e) => e.id !== excludeId)
      .map((e) => String(e.fileName || '').toLowerCase())
  );
  let candidate = base;
  if (!used.has(candidate.toLowerCase())) return candidate;
  const stem = base.replace(/\.enem$/i, '');
  let index = 2;
  while (used.has(`${stem}-${index}.enem`.toLowerCase())) index += 1;
  candidate = `${stem}-${index}.enem`;
  return candidate;
}

export function createEssay({ theme, themeId = null, stage = 'completa', fileName, essays = [] } = {}) {
  const now = new Date().toISOString();
  const themeText = theme || 'Tema livre ENEM';
  const baseName = fileName || `${slugify(themeText)}.enem`;
  return {
    id: uid('essay'),
    fileName: uniqueFileName(essays, baseName),
    title: themeText,
    theme: themeText,
    themeId: themeId ?? null,
    stage,
    text: '',
    sessionId: null,
    createdAt: now,
    updatedAt: now,
    lastAnalysis: null,
    bestScore: null,
    versions: []
  };
}

export function stageLabel(id) {
  return STAGES.find((s) => s.id === id)?.label || id;
}

export function stageShort(id) {
  return STAGES.find((s) => s.id === id)?.short || id;
}

export function levelLabel(id) {
  return LEVELS.find((l) => l.id === id)?.label || id;
}

export function levelShort(id) {
  return LEVELS.find((l) => l.id === id)?.short || id;
}

export function getActiveEssay(state) {
  return state.essays.find((e) => e.id === state.activeEssayId) || null;
}

export function getChat(state, essayId) {
  if (!essayId) return [];
  return Array.isArray(state.chatByEssay[essayId]) ? state.chatByEssay[essayId] : [];
}

export function pushChat(state, essayId, message) {
  if (!essayId) return;
  const list = Array.isArray(state.chatByEssay[essayId]) ? state.chatByEssay[essayId] : [];
  list.push(message);
  state.chatByEssay[essayId] = list.slice(-40);
}

export function clearChat(state, essayId) {
  if (!essayId) return;
  state.chatByEssay[essayId] = [];
}

export function touchEssay(essay) {
  essay.updatedAt = new Date().toISOString();
}

export function shortTheme(text, max = 46) {
  const value = String(text || 'Tema livre ENEM');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/* ------------------------------------------------------------------ */
/* Histórico de versões (o "source control" da redação)                */
/* ------------------------------------------------------------------ */

export function ensureVersions(essay) {
  if (!essay) return [];
  if (!Array.isArray(essay.versions)) essay.versions = [];
  return essay.versions;
}

/**
 * Cria um ponto de restauração se o texto mudou desde a última versão.
 * As versões mais recentes ficam primeiro. O limite evita estourar o
 * localStorage sem perder o histórico recente.
 */
export function snapshotEssay(essay, { label = 'Rascunho salvo', force = false, limit = 30 } = {}) {
  if (!essay) return null;
  const versions = ensureVersions(essay);
  const text = String(essay.text || '');
  const latest = versions[0];
  if (!force && latest && latest.text === text) return null;

  const version = {
    id: uid('ver'),
    at: new Date().toISOString(),
    label: String(label || 'Rascunho salvo').slice(0, 60),
    text,
    words: text.trim() ? text.trim().split(/\s+/).length : 0,
    stage: essay.stage || 'completa',
    theme: essay.theme || 'Tema livre ENEM'
  };
  versions.unshift(version);
  if (versions.length > limit) versions.length = limit;
  return version;
}

export function findVersion(essay, versionId) {
  return ensureVersions(essay).find((version) => version.id === versionId) || null;
}

export function restoreEssayVersion(essay, versionId) {
  const version = findVersion(essay, versionId);
  if (!version) return null;
  snapshotEssay(essay, { label: 'Antes de restaurar versão' });
  essay.text = String(version.text || '');
  touchEssay(essay);
  return version;
}

export function versionTime(version) {
  try {
    return new Date(version.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '—';
  }
}
