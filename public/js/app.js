import { icons } from './icons.js';
import { api } from './api.js';
import { escapeHtml, escapeAttr, debounce, formatTime, formatDate } from './dom.js';
import { createEssayEditor } from './editor.js';
import { analyzeStructure, structureChecklist, isIntroductionOnly, roleLabel } from './structure.js';
import { buildLocalCoach, coachToText, coachForProblem, pickFocusProblem } from './coach.js';
import { diffLines, diffStats, unifiedDiffText } from './diff.js';
import { runTerminalCommand } from './terminal.js';
import {
  setMonacoKnowledge,
  setMonacoTutorHandler,
  createMonacoDiffEditor,
  loadMonaco
} from './monaco.js';
import {
  LEVELS,
  STAGES,
  DEFAULT_SETTINGS,
  loadState,
  saveState,
  resetState,
  createEssay,
  getActiveEssay,
  getChat,
  pushChat,
  clearChat,
  touchEssay,
  stageLabel,
  stageShort,
  levelLabel,
  levelShort,
  shortTheme,
  slugify,
  uniqueFileName,
  uid,
  ensureVersions,
  snapshotEssay,
  findVersion,
  restoreEssayVersion,
  versionTime
} from './store.js';
import {
  lintEssay,
  countSeverities,
  topSuggestion,
  countWords,
  estimateLines,
  findLineByTrecho
} from './lint.js';

const FALLBACK_THEMES = [
  {
    id: 1,
    slug: 'enem-2025-envelhecimento',
    titulo: 'Perspectivas acerca do envelhecimento na sociedade brasileira',
    eixo_tematico: 'Trabalho, Envelhecimento e Dignidade Humana',
    ano_referencia: 2025
  },
  {
    id: 2,
    slug: 'enem-2024-heranca-africana',
    titulo: 'Desafios para a valorização da herança africana no Brasil',
    eixo_tematico: 'Desigualdade, Racismo e Invisibilidade Social',
    ano_referencia: 2024
  },
  {
    id: 3,
    slug: 'enem-2023-trabalho-cuidado',
    titulo: 'Desafios para o enfrentamento da invisibilidade do trabalho de cuidado realizado pela mulher no Brasil',
    eixo_tematico: 'Estado, Cidadania e Direitos',
    ano_referencia: 2023
  },
  {
    id: 4,
    slug: 'tema-inedito-ia-educacao',
    titulo: 'Caminhos para democratizar e regulamentar o uso da Inteligência Artificial na educação básica brasileira',
    eixo_tematico: 'Cultura, Tecnologia e Educação',
    ano_referencia: null
  }
];

const COMPETENCIES = [
  { key: 'nota_c1', label: 'C1 · Norma culta' },
  { key: 'nota_c2', label: 'C2 · Tema e repertório' },
  { key: 'nota_c3', label: 'C3 · Projeto de texto' },
  { key: 'nota_c4', label: 'C4 · Coesão' },
  { key: 'nota_c5', label: 'C5 · Intervenção' }
];

const C5_LABELS = {
  agente: 'Agente',
  acao: 'Ação',
  meio: 'Meio',
  efeito: 'Efeito',
  detalhamento: 'Detalhamento'
};

const $ = (id) => document.getElementById(id);

let state = loadState();
let themes = FALLBACK_THEMES.slice();
let providers = [];
let activeProviderId = '';
let connectivesCache = null;
let editor = null;
let currentProblems = [];
let activePanel = 'problems';
let busy = { verify: false, chat: false };
let lastCursor = { line: 1, col: 1 };
let online = null;
let outputLog = [];
let knowledge = {
  connectives: null,
  repertorios: null,
  matriz: null,
  installedPacks: []
};
let editorInitToken = 0;
let editorLoading = false;
let pendingEditorSetup = false;
let currentStructure = null;
let currentCoach = null;
let currentAiCoach = null;
let currentAiCoachKey = '';
let dismissedCoachKey = null;
let lastProactiveKey = null;
let proactiveTimer = null;
let nudgeHideTimer = null;
let coachAiTimer = null;
let coachAiBusy = false;
let lastCoachAiAt = 0;
let coachAiFailures = 0;
let lastCoachAiFingerprint = '';
let splitOpen = false;
let splitBaseText = '';
let splitTarget = 'base';
let splitDiffEditor = null;
let splitRenderToken = 0;
let zenMode = false;
let terminalLog = [];
let terminalHistory = [];
let terminalHistoryIndex = -1;
let searchCaseSensitive = false;
let pendingChord = false;
let chordTimer = null;

const persistSoon = debounce(() => persist(), 550);

/* ------------------------------------------------------------------ */
/* Utilidades de interface                                             */
/* ------------------------------------------------------------------ */

function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    const name = el.getAttribute('data-icon');
    el.innerHTML = icons[name] || '';
    el.removeAttribute('data-icon');
  });
}

function setBusy(button, isBusy, busyLabel = 'Processando…') {
  if (!button) return;
  if (button._idleHtml === undefined) button._idleHtml = button.innerHTML;
  button.disabled = Boolean(isBusy);
  button.innerHTML = isBusy ? `${icons.refresh} ${escapeHtml(busyLabel)}` : button._idleHtml;
}

function toast(message, type = 'info', timeout = 4200) {
  const root = $('toastRoot');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = String(message || '');
  root.appendChild(el);
  window.setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    el.style.transition = 'opacity .2s, transform .2s';
    window.setTimeout(() => el.remove(), 220);
  }, timeout);
}

function setSaveIndicator(status) {
  const el = $('saveIndicator');
  if (!el) return;
  el.classList.remove('dirty', 'saving');
  if (status === 'saving') {
    el.textContent = 'Salvando…';
    el.classList.add('saving');
  } else if (status === 'dirty' || status === 'error') {
    el.textContent = 'Não salvo';
    el.classList.add('dirty');
  } else {
    el.textContent = 'Salvo';
  }
}

function markDirty() {
  if (state.settings.autosave === false) {
    setSaveIndicator('dirty');
    return;
  }
  setSaveIndicator('saving');
  persistSoon();
}

function persist() {
  const ok = saveState(state);
  setSaveIndicator(ok ? 'saved' : 'error');
  return ok;
}

function activeEssay() {
  return getActiveEssay(state);
}

function normalizeState() {
  if (!Array.isArray(state.essays)) state.essays = [];
  if (!state.chatByEssay || typeof state.chatByEssay !== 'object') state.chatByEssay = {};
  if (!state.ui || typeof state.ui !== 'object') state.ui = {};

  for (const essay of state.essays) {
    if (typeof essay.text !== 'string') essay.text = '';
    if (!essay.stage) essay.stage = 'completa';
    if (!essay.theme) essay.theme = 'Tema livre ENEM';
    if (!essay.title) essay.title = essay.theme;
    if (!essay.fileName) essay.fileName = `${slugify(essay.theme)}.enem`;
    if (!Array.isArray(essay.aiProblems)) essay.aiProblems = [];
    if (!Array.isArray(essay.liveProblems)) essay.liveProblems = [];
    if (!Array.isArray(essay.versions)) essay.versions = [];
  }

  const validIds = new Set(state.essays.map((essay) => essay.id));
  state.openEssayIds = (Array.isArray(state.openEssayIds) ? state.openEssayIds : []).filter((id) =>
    validIds.has(id)
  );

  if (!validIds.has(state.activeEssayId)) state.activeEssayId = null;
  if (!state.activeEssayId) {
    state.activeEssayId =
      state.openEssayIds[state.openEssayIds.length - 1] || state.essays[0]?.id || null;
  }
  if (state.activeEssayId && !state.openEssayIds.includes(state.activeEssayId)) {
    state.openEssayIds.push(state.activeEssayId);
  }
  if (typeof state.ui.chatOpen !== 'boolean') state.ui.chatOpen = true;
  if (typeof state.ui.sidebarCollapsed !== 'boolean') state.ui.sidebarCollapsed = false;
  if (!Number.isFinite(Number(state.ui.sidebarWidth))) state.ui.sidebarWidth = 260;
  if (!Number.isFinite(Number(state.ui.chatWidth))) state.ui.chatWidth = 340;
  if (!Number.isFinite(Number(state.ui.panelHeight))) state.ui.panelHeight = 190;
  if (typeof state.ui.panelCollapsed !== 'boolean') state.ui.panelCollapsed = true;
  if (!state.ui.view) state.ui.view = 'explorer';
  if (!state.ui.splitOpen) state.ui.splitOpen = false;
  if (!Array.isArray(state.openEssayIds)) state.openEssayIds = [];
  if (!Array.isArray(state.settings.extensions)) state.settings.extensions = [];
  if (typeof state.settings.liveCoach !== 'boolean') {
    state.settings.liveCoach = Boolean(DEFAULT_SETTINGS.liveCoach);
  }
  if (typeof state.settings.tutorProactive !== 'boolean') {
    state.settings.tutorProactive = Boolean(DEFAULT_SETTINGS.tutorProactive);
  }
  if (!state.settings.editorEngine) state.settings.editorEngine = DEFAULT_SETTINGS.editorEngine;
  if (typeof state.settings.wordWrap !== 'boolean') state.settings.wordWrap = true;
}

const LAYOUT_LIMITS = {
  sidebar: { min: 200, max: 560, default: 260 },
  chat: { min: 280, max: 640, default: 340 },
  minEditor: 320
};

const PANEL_LIMITS = { min: 120, max: 520, default: 190, minEditorHeight: 180 };

function clampPanelWidth(kind, value) {
  const limits = LAYOUT_LIMITS[kind];
  const workbench = $('workbench');
  const fallback = Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : limits.default;
  if (!workbench) return Math.max(limits.min, Math.min(limits.max, Math.round(fallback)));
  const other =
    kind === 'sidebar'
      ? state.ui.chatOpen
        ? Number(state.ui.chatWidth) || LAYOUT_LIMITS.chat.default
        : 0
      : !state.ui.sidebarCollapsed
        ? Number(state.ui.sidebarWidth) || LAYOUT_LIMITS.sidebar.default
        : 0;
  const available = workbench.clientWidth - other - LAYOUT_LIMITS.minEditor;
  const max = Math.max(limits.min, Math.min(limits.max, available));
  return Math.max(limits.min, Math.min(max, Math.round(fallback)));
}

function applyLayoutWidths() {
  const workbench = $('workbench');
  if (!workbench) return;
  if (window.innerWidth <= 980) {
    workbench.style.removeProperty('--sidebar-width');
    workbench.style.removeProperty('--chat-width');
    return;
  }
  const sidebarWidth = clampPanelWidth('sidebar', state.ui.sidebarWidth);
  const chatWidth = clampPanelWidth('chat', state.ui.chatWidth);
  state.ui.sidebarWidth = sidebarWidth;
  state.ui.chatWidth = chatWidth;
  workbench.style.setProperty('--sidebar-width', `${sidebarWidth}px`);
  workbench.style.setProperty('--chat-width', `${chatWidth}px`);
}

function updateLayoutButtons() {
  const workbench = $('workbench');
  if (!workbench) return;
  const narrow = window.innerWidth <= 980;
  const explorerVisible = narrow
    ? workbench.classList.contains('mobile-sidebar')
    : !state.ui.sidebarCollapsed;
  const chatVisible = Boolean(state.ui.chatOpen);
  const explorerBtn = $('toggleExplorerBtn');
  const chatBtn = $('toggleChatBtn');
  if (explorerBtn) {
    explorerBtn.classList.toggle('active', explorerVisible);
    explorerBtn.setAttribute('aria-pressed', String(explorerVisible));
  }
  if (chatBtn) {
    chatBtn.classList.toggle('active', chatVisible);
    chatBtn.setAttribute('aria-pressed', String(chatVisible));
  }
}

function toggleSidebar() {
  const workbench = $('workbench');
  if (!workbench) return;
  if (window.innerWidth <= 980) {
    const opened = workbench.classList.toggle('mobile-sidebar');
    if (opened && state.ui.chatOpen) {
      state.ui.chatOpen = false;
      workbench.classList.add('chat-closed');
    }
  } else {
    workbench.classList.remove('mobile-sidebar');
    state.ui.sidebarCollapsed = !state.ui.sidebarCollapsed;
    workbench.classList.toggle('sidebar-collapsed', state.ui.sidebarCollapsed);
    if (!state.ui.sidebarCollapsed) applyLayoutWidths();
  }
  updateLayoutButtons();
  persist();
}

function applyUiState() {
  const workbench = $('workbench');
  if (!workbench) return;
  workbench.classList.toggle('chat-closed', !state.ui.chatOpen);
  workbench.classList.toggle(
    'sidebar-collapsed',
    Boolean(state.ui.sidebarCollapsed) && window.innerWidth > 980
  );
  workbench.classList.remove('mobile-sidebar');
  document.querySelectorAll('#sidebar .sidebar-view').forEach((section) => {
    section.classList.toggle('hidden', section.dataset.view !== 'explorer');
  });
  const panel = $('bottomPanel');
  if (panel) panel.classList.toggle('collapsed', state.ui.panelCollapsed !== false);
  applyLayoutWidths();
  applyPanelHeight();
  updateLayoutButtons();
  syncPanelChrome();
}

function addOutput(text, kind = 'info') {
  outputLog.push({ at: new Date().toISOString(), text: String(text), kind });
  if (outputLog.length > 120) outputLog = outputLog.slice(-120);
}

function richText(content) {
  return escapeHtml(content || '')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>');
}

function downloadFile(name, content, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function providerLabel(id) {
  const target = id || activeProviderId;
  const found = providers.find((p) => p.id === target);
  if (found) return found.label.replace(/\s*\(.*?\)\s*/g, '').trim() || found.id;
  return String(target || 'IA');
}

function scoreClass(total) {
  if (total >= 800) return 'good';
  if (total >= 560) return 'mid';
  return 'bad';
}

/* ------------------------------------------------------------------ */
/* Modais                                                              */
/* ------------------------------------------------------------------ */

function openModal({ title = '', body = '', footer = '', wide = false, onMount = null, onClose = null }) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
      <div class="modal-header">
        <span>${escapeHtml(title)}</span>
        <button class="icon-btn" data-close title="Fechar">${icons.close}</button>
      </div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-footer">${footer}</div>` : ''}
    </div>`;

  const root = $('modalRoot');
  root.appendChild(overlay);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.remove();
    onClose?.();
  };
  overlay._close = close;
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  overlay.querySelector('[data-close]').addEventListener('click', close);
  onMount?.({ overlay, close, body: overlay.querySelector('.modal-body'), footer: overlay.querySelector('.modal-footer') });
  return { overlay, close };
}

function confirmDialog({ title, message, confirmLabel = 'Confirmar', danger = false, onConfirm }) {
  const { overlay, close } = openModal({
    title,
    body: `<p>${escapeHtml(message)}</p>`,
    footer: `<button class="btn btn-ghost" data-cancel>Cancelar</button>
      <button class="btn ${danger ? 'btn-danger-ghost' : 'btn-primary'}" data-confirm>${escapeHtml(
      confirmLabel
    )}</button>`
  });
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  overlay.querySelector('[data-confirm]').addEventListener('click', () => {
    close();
    onConfirm?.();
  });
}

/* ------------------------------------------------------------------ */
/* Login / perfil                                                      */
/* ------------------------------------------------------------------ */

function profileFromUser(user, fallbackLevel = 'iniciante') {
  const local = state.profile && state.profile.id === user.id ? state.profile : {};
  return {
    ...local,
    id: user.id,
    username: user.username,
    email: user.email || local.email || '',
    name: local.name || user.displayName || user.username,
    level: local.level || user.level || fallbackLevel,
    role: user.role || local.role || 'student',
    createdAt: local.createdAt || new Date().toISOString()
  };
}

function oauthErrorMessage(code, providerParam) {
  const labels = { google: 'Google', github: 'GitHub', apple: 'Apple' };
  const providerLabel = labels[String(providerParam || '').toLowerCase()] || 'o provedor social';
  const messages = {
    provider_not_configured: `O login com ${providerLabel} ainda não está configurado neste servidor. Configure as credenciais OAuth no ambiente (por exemplo, GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET) e reinicie o serviço.`,
    access_denied: 'Login social cancelado ou permissão negada.',
    provider_denied: 'O provedor social não autorizou o login. Tente novamente.',
    invalid_state: 'A sessão de login social expirou ou é inválida. Tente novamente.',
    missing_code: 'O provedor social não retornou o código de autorização. Tente novamente.',
    provider_invalid: 'Provedor de login social inválido.',
    provider_rejected: 'O provedor social recusou a autenticação. Tente novamente.',
    provider_unreachable: 'Não foi possível conectar ao provedor social. Tente novamente.',
    provider_invalid_token: 'Não foi possível validar a resposta do provedor social.',
    provider_invalid_profile: 'O provedor social não retornou os dados necessários para entrar.',
    email_unverified: `Seu e-mail no ${providerLabel} não está verificado. Verifique-o no provedor e tente novamente.`,
    email_missing: `O ${providerLabel} não forneceu um e-mail para criar sua conta.`,
    oauth_failed: 'Não foi possível concluir o login social. Tente novamente.'
  };
  return messages[code] || messages.oauth_failed;
}

function initWelcome() {
  hydrateIcons(document);
  const urlParams = new URLSearchParams(window.location.search);
  const oauthError = urlParams.get('auth_error');
  const oauthProviderParam = urlParams.get('provider');
  const oauthSuccess = urlParams.get('auth') === 'success';
  if (oauthError || oauthSuccess) {
    window.history.replaceState(null, '', window.location.pathname);
  }

  let authMode = 'login';
  let authBusy = false;
  const welcomeForm = $('welcomeForm');
  const verifyEmailBox = $('verifyEmailBox');
  const recoveryBox = $('recoveryBox');
  const tabLogin = $('authTabLogin');
  const tabRegister = $('authTabRegister');
  const registerFields = $('registerFields');
  const consentCheckbox = $('welcomeConsent');
  const submitBtn = $('welcomeSubmitBtn');
  const submitLabel = $('welcomeSubmitLabel');
  const errorEl = $('welcomeError');

  const setWelcomeError = (message) => {
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
  };
  const clearWelcomeError = () => {
    errorEl?.classList.add('hidden');
  };
  const syncSubmitDisabled = () => {
    if (!submitBtn) return;
    submitBtn.disabled = authBusy || !consentCheckbox?.checked;
  };
  const showPanel = (panel) => {
    welcomeForm?.classList.toggle('hidden', panel !== 'form');
    verifyEmailBox?.classList.toggle('hidden', panel !== 'verify');
    recoveryBox?.classList.toggle('hidden', panel !== 'recovery');
  };

  const setAuthMode = (mode) => {
    authMode = mode === 'register' ? 'register' : 'login';
    const registering = authMode === 'register';
    clearWelcomeError();
    if (tabLogin && tabRegister) {
      tabLogin.className = registering ? 'btn btn-ghost' : 'btn btn-primary';
      tabRegister.className = registering ? 'btn btn-primary' : 'btn btn-ghost';
      tabLogin.setAttribute('aria-selected', String(!registering));
      tabRegister.setAttribute('aria-selected', String(registering));
    }
    registerFields?.classList.toggle('hidden', !registering);
    const usernameInput = $('welcomeUsername');
    if (usernameInput) {
      usernameInput.placeholder = registering ? 'Ex.: ana-2026' : 'Ex.: ana-2026 ou ana@exemplo.com';
    }
    const passwordInput = $('welcomePassword');
    if (passwordInput) {
      passwordInput.autocomplete = registering ? 'new-password' : 'current-password';
    }
    const title = $('welcomeAuthTitle');
    const subtitle = $('welcomeAuthSubtitle');
    const hint = $('passwordHint');
    if (registering) {
      if (title) title.textContent = 'Criar conta';
      if (subtitle) subtitle.textContent = 'Cadastre usuário, e-mail e senha. Enviaremos um código de 6 dígitos para verificar se o e-mail existe e é seu.';
      if (hint) hint.textContent = 'A senha precisa ter no mínimo 8 caracteres, com maiúscula, minúscula, número e símbolo (ex.: Senha1!).';
      if (submitLabel) submitLabel.textContent = 'Criar conta e enviar código';
    } else {
      if (title) title.textContent = 'Entrar na sua conta';
      if (subtitle) subtitle.textContent = 'Use seu usuário ou e-mail e senha, ou entre com o Google.';
      if (hint) hint.textContent = 'Esqueceu a senha? Use o link “Esqueci minha senha” abaixo.';
      if (submitLabel) submitLabel.textContent = 'Entrar no estúdio';
    }
  };

  tabLogin?.addEventListener('click', () => setAuthMode('login'));
  tabRegister?.addEventListener('click', () => setAuthMode('register'));
  setAuthMode('login');

  consentCheckbox?.addEventListener('change', () => {
    if (consentCheckbox.checked) clearWelcomeError();
    syncSubmitDisabled();
  });
  syncSubmitDisabled();

  const oauthButtons = Array.from(document.querySelectorAll('[data-oauth]'));
  let oauthStatus = {};
  api
    .authProviders()
    .then((data) => {
      oauthStatus = data?.providers || {};
      for (const btn of oauthButtons) {
        const info = oauthStatus[btn.dataset.oauth];
        if (!info) continue;
        if (!info.configured) {
          btn.classList.add('oauth-unavailable');
          btn.title = `${info.label} não está configurado neste servidor`;
        }
      }
    })
    .catch(() => {});

  for (const btn of oauthButtons) {
    btn.addEventListener('click', () => {
      const provider = btn.dataset.oauth;
      if (!consentCheckbox?.checked) {
        setWelcomeError('Você precisa aceitar os termos e a Política de Privacidade.');
        return;
      }
      const info = oauthStatus[provider];
      if (info && info.configured === false) {
        setWelcomeError(oauthErrorMessage('provider_not_configured', provider));
        return;
      }
      clearWelcomeError();
      btn.disabled = true;
      window.location.href = `/api/auth/oauth/${provider}`;
    });
  }

  // ----- Verificação de e-mail (código de 6 dígitos) -----
  let pendingVerifyEmail = '';
  let resendTimer = null;
  const verifyError = $('verifyError');
  const verifyInfo = $('verifyInfo');
  const resendBtn = $('resendCodeBtn');
  const setVerifyError = (message) => {
    if (!verifyError) return;
    verifyError.textContent = message;
    verifyError.classList.remove('hidden');
  };
  const clearVerifyMessages = () => {
    verifyError?.classList.add('hidden');
    verifyInfo?.classList.add('hidden');
  };
  const resetResendButton = () => {
    clearInterval(resendTimer);
    resendTimer = null;
    if (!resendBtn) return;
    resendBtn.disabled = false;
    resendBtn.textContent = 'Reenviar';
  };
  const startResendCooldown = (seconds = 60) => {
    clearInterval(resendTimer);
    if (!resendBtn) return;
    let left = Math.max(1, Math.ceil(seconds));
    resendBtn.disabled = true;
    resendBtn.textContent = `Reenviar (${left}s)`;
    resendTimer = window.setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(resendTimer);
        resendTimer = null;
        resendBtn.disabled = false;
        resendBtn.textContent = 'Reenviar';
      } else {
        resendBtn.textContent = `Reenviar (${left}s)`;
      }
    }, 1000);
  };
  const showVerifyBox = (email, devCode, { emailSent = true, intro } = {}) => {
    pendingVerifyEmail = email;
    showPanel('verify');
    const target = $('verifyEmailTarget');
    if (target) target.textContent = email;
    const introEl = $('verifyIntro');
    if (introEl) {
      introEl.textContent =
        intro ||
        (emailSent
          ? 'Enviamos um código de 6 dígitos para confirmar que este e-mail existe e é seu. Confira também a caixa de spam.'
          : 'Digite o código de 6 dígitos enviado ao seu e-mail ou clique em Reenviar.');
    }
    clearVerifyMessages();
    if (devCode && verifyInfo) {
      verifyInfo.textContent = `Modo desenvolvimento (sem envio de e-mail): seu código de verificação é ${devCode}.`;
      verifyInfo.classList.remove('hidden');
    }
    const codeInput = $('verifyCodeInput');
    if (codeInput) codeInput.value = '';
    if (emailSent) startResendCooldown(60);
    else resetResendButton();
    codeInput?.focus();
  };

  $('verifyCodeBtn')?.addEventListener('click', async () => {
    const code = String($('verifyCodeInput')?.value || '').trim();
    const btn = $('verifyCodeBtn');
    if (!/^\d{6}$/.test(code)) {
      setVerifyError('Digite o código de 6 dígitos enviado por e-mail.');
      return;
    }
    if (!pendingVerifyEmail) {
      setVerifyError('Volte e informe o e-mail novamente.');
      return;
    }
    clearVerifyMessages();
    if (btn) btn.disabled = true;
    try {
      const data = await api.verifyEmail({ email: pendingVerifyEmail, code });
      state.profile = profileFromUser(data.user);
      persist();
      clearInterval(resendTimer);
      resendTimer = null;
      await enterApp();
    } catch (err) {
      setVerifyError(err.message || 'Código inválido ou expirado.');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  $('resendCodeBtn')?.addEventListener('click', async () => {
    if (!pendingVerifyEmail) return;
    const btn = $('resendCodeBtn');
    clearVerifyMessages();
    if (btn) btn.disabled = true;
    try {
      const res = await api.resendVerification({ email: pendingVerifyEmail });
      if (verifyInfo) {
        verifyInfo.textContent = res.devCode
          ? `Modo desenvolvimento (sem envio de e-mail): novo código ${res.devCode}.`
          : res.message || 'Se o e-mail estiver cadastrado e ainda não verificado, enviamos um novo código.';
        verifyInfo.classList.remove('hidden');
      }
      startResendCooldown(60);
    } catch (err) {
      setVerifyError(err.message || 'Não foi possível reenviar o código.');
      if (err.data?.retryAfterSeconds) startResendCooldown(err.data.retryAfterSeconds);
      else resetResendButton();
    }
  });

  $('verifyCodeInput')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      $('verifyCodeBtn')?.click();
    }
  });

  $('verifyBackBtn')?.addEventListener('click', () => {
    resetResendButton();
    clearVerifyMessages();
    showPanel('form');
    setAuthMode('login');
    $('welcomeUsername')?.focus();
  });

  // ----- Recuperação de senha -----
  const recoveryMsg = $('recoveryMsg');
  const recoveryError = $('recoveryError');
  const setRecoveryError = (message) => {
    if (!recoveryError) return;
    recoveryError.textContent = message;
    recoveryError.classList.remove('hidden');
  };
  const clearRecoveryMessages = () => {
    recoveryError?.classList.add('hidden');
    recoveryMsg?.classList.add('hidden');
  };
  $('openRecoveryBtn')?.addEventListener('click', (event) => {
    event.preventDefault();
    clearRecoveryMessages();
    const emailInput = $('recoveryEmailInput');
    if (emailInput && !emailInput.value) {
      const typed = $('welcomeEmail')?.value || $('welcomeUsername')?.value || '';
      if (typed.includes('@')) emailInput.value = typed.trim();
    }
    $('recoveryResetFields')?.classList.add('hidden');
    showPanel('recovery');
    $('recoveryEmailInput')?.focus();
  });
  $('recoveryEmailInput')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      $('sendRecoveryBtn')?.click();
    }
  });
  for (const id of ['recoveryCodeInput', 'recoveryNewPassInput']) {
    $(id)?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        $('confirmRecoveryBtn')?.click();
      }
    });
  }
  $('backToLoginBtn')?.addEventListener('click', () => {
    clearRecoveryMessages();
    showPanel('form');
    setAuthMode('login');
  });
  $('sendRecoveryBtn')?.addEventListener('click', async () => {
    const email = String($('recoveryEmailInput')?.value || '').trim();
    const btn = $('sendRecoveryBtn');
    clearRecoveryMessages();
    if (!isValidEmailAddress(email)) {
      setRecoveryError('Informe um endereço de e-mail válido.');
      return;
    }
    if (btn) btn.disabled = true;
    try {
      const res = await api.forgotPassword({ email });
      $('recoveryResetFields')?.classList.remove('hidden');
      if (recoveryMsg) {
        recoveryMsg.textContent = res.devCode
          ? `Modo desenvolvimento (sem envio de e-mail): código de recuperação ${res.devCode}.`
          : res.message || 'Se o e-mail estiver cadastrado, enviaremos um código de recuperação. Confira também o spam.';
        recoveryMsg.classList.remove('hidden');
      }
    } catch (err) {
      setRecoveryError(err.message || 'Não foi possível enviar o código de recuperação.');
    } finally {
      if (btn) btn.disabled = false;
    }
  });
  $('confirmRecoveryBtn')?.addEventListener('click', async () => {
    const email = String($('recoveryEmailInput')?.value || '').trim();
    const code = String($('recoveryCodeInput')?.value || '').trim();
    const newPassword = String($('recoveryNewPassInput')?.value || '');
    const btn = $('confirmRecoveryBtn');
    clearRecoveryMessages();
    if (!isValidEmailAddress(email)) {
      setRecoveryError('Informe um endereço de e-mail válido.');
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setRecoveryError('Digite o código de 6 dígitos enviado por e-mail.');
      return;
    }
    const passwordIssue = passwordStrengthIssue(newPassword);
    if (passwordIssue) {
      setRecoveryError(passwordIssue);
      return;
    }
    if (btn) btn.disabled = true;
    try {
      await api.resetPassword({ email, code, newPassword });
      if (recoveryMsg) {
        recoveryMsg.textContent = 'Senha redefinida com sucesso! Volte ao login e entre com a nova senha.';
        recoveryMsg.classList.remove('hidden');
      }
      const codeInput = $('recoveryCodeInput');
      const passInput = $('recoveryNewPassInput');
      if (codeInput) codeInput.value = '';
      if (passInput) passInput.value = '';
      const usernameInput = $('welcomeUsername');
      if (usernameInput && !usernameInput.value) usernameInput.value = email;
    } catch (err) {
      setRecoveryError(err.message || 'Código inválido ou expirado.');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // ----- Login e cadastro -----
  welcomeForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearWelcomeError();
    const username = String($('welcomeUsername')?.value || '').trim();
    const email = String($('welcomeEmail')?.value || '').trim().toLowerCase();
    const password = String($('welcomePassword')?.value || '');
    const displayName = String($('welcomeName')?.value || '').trim() || username;
    const level = document.querySelector('input[name="welcomeLevel"]:checked')?.value || 'iniciante';

    if (!consentCheckbox?.checked) {
      setWelcomeError('Você precisa aceitar os termos e a Política de Privacidade.');
      return;
    }
    if (authMode === 'register') {
      if (username.length < 3 || !/^[a-z0-9._-]+$/i.test(username)) {
        setWelcomeError('Nome de usuário deve ter pelo menos 3 caracteres (letras, números, ".", "_" ou "-").');
        return;
      }
      if (!isValidEmailAddress(email)) {
        setWelcomeError('Informe um endereço de e-mail válido para receber o código de verificação.');
        return;
      }
      const passwordIssue = passwordStrengthIssue(password);
      if (passwordIssue) {
        setWelcomeError(passwordIssue);
        return;
      }
    } else if (!username || !password) {
      setWelcomeError('Informe seu usuário ou e-mail e sua senha.');
      return;
    }

    authBusy = true;
    syncSubmitDisabled();
    try {
      if (authMode === 'register') {
        const data = await api.register({ username, email, password, displayName, level });
        if (data.requiresVerification) {
          const intro = data.emailSent
            ? undefined
            : data.devCode
              ? 'Conta criada. Como o envio de e-mail não está configurado neste ambiente, confirme o e-mail com o código exibido abaixo.'
              : 'Conta criada. Digite o código de 6 dígitos enviado ao seu e-mail ou clique em Reenviar.';
          showVerifyBox(data.email || email, data.devCode, { emailSent: Boolean(data.emailSent), intro });
          return;
        }
      }
      const data = await api.login({ username, password });
      state.profile = profileFromUser(data.user, level);
      persist();
      await enterApp();
    } catch (err) {
      if (err.data?.code === 'EMAIL_NOT_VERIFIED' && err.data?.email) {
        showVerifyBox(err.data.email, null, {
          emailSent: false,
          intro: 'Sua conta ainda não foi verificada. Digite o código de 6 dígitos enviado ao seu e-mail ou clique em Reenviar.'
        });
        return;
      }
      setWelcomeError(err.message || 'Falha na autenticação. Tente novamente.');
    } finally {
      authBusy = false;
      syncSubmitDisabled();
    }
  });

  $('openPrivacyBtn')?.addEventListener('click', (event) => {
    event.preventDefault();
    $('privacyModal')?.classList.remove('hidden');
  });
  $('closePrivacyBtn')?.addEventListener('click', () => {
    $('privacyModal')?.classList.add('hidden');
  });

  // Restaura a sessão real do servidor (cookie HttpOnly), não apenas o perfil local.
  (async () => {
    let sessionRestored = false;
    try {
      const data = await api.me();
      if (data?.user) {
        state.profile = profileFromUser(data.user);
        persist();
        await enterApp();
        sessionRestored = true;
      }
    } catch (err) {
      if (err.status === 401) {
        if (state.profile) {
          state.profile = null;
          persist();
        }
      } else if (state.profile) {
        setWelcomeError('Não foi possível validar sua sessão com o servidor. Tente novamente.');
      }
    }
    if (sessionRestored) return;
    for (const btn of oauthButtons) btn.disabled = false;
    $('welcomeScreen')?.classList.remove('hidden');
    $('appShell')?.classList.add('hidden');
    syncSubmitDisabled();
    if (oauthError) {
      setWelcomeError(oauthErrorMessage(oauthError, oauthProviderParam));
    } else if (oauthSuccess) {
      setWelcomeError('Login social concluído, mas não foi possível recuperar sua sessão. Entre novamente.');
    }
  })();
}

function isValidEmailAddress(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim().toLowerCase());
}

function passwordStrengthIssue(password) {
  const pass = String(password || '');
  if (pass.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
  if (!/[A-Z]/.test(pass)) return 'A senha deve conter pelo menos 1 letra maiúscula.';
  if (!/[a-z]/.test(pass)) return 'A senha deve conter pelo menos 1 letra minúscula.';
  if (!/[0-9]/.test(pass)) return 'A senha deve conter pelo menos 1 número.';
  if (!/[^A-Za-z0-9]/.test(pass)) return 'A senha deve conter pelo menos 1 caractere especial (ex.: !@#$%).';
  return '';
}

function updateEditorVisibility() {
  const hasEssay = Boolean(activeEssay());
  const engine = editor?.engine === 'monaco' ? 'monaco' : 'light';
  const codeEditor = $('codeEditor');
  const monacoHost = $('monacoEditor');
  const minimap = $('minimap');
  const empty = $('editorEmpty');
  empty?.classList.toggle('hidden', hasEssay);
  codeEditor?.classList.toggle('hidden', !hasEssay || !editor || engine === 'monaco');
  monacoHost?.classList.toggle('hidden', !hasEssay || !editor || engine !== 'monaco');
  minimap?.classList.toggle('hidden', !hasEssay || !editor || engine === 'monaco' || !state.settings.minimap);
  if (editor && typeof editor.layout === 'function') {
    window.requestAnimationFrame(() => editor?.layout?.());
  }
}

function setupMonacoTutorHandler() {
  setMonacoTutorHandler((payload) => handleMonacoTutorHelp(payload));
}

async function setupEditor({ announce = false } = {}) {
  if (editorLoading) {
    pendingEditorSetup = true;
    return;
  }
  editorLoading = true;
  const token = ++editorInitToken;
  const pref = state.settings.editorEngine || 'auto';
  try {
    const next = await createEssayEditor({
      engine: pref,
      monacoHost: $('monacoEditor'),
      minimapHost: $('minimap'),
      textarea: $('editorInput'),
      backdrop: $('editorBackdrop'),
      fontSize: state.settings.fontSize,
      minimap: Boolean(state.settings.minimap),
      wordWrap: state.settings.wordWrap !== false,
      onChange: handleEditorChange,
      onCursor: handleCursor,
      onEngineFallback: (error) => {
        addOutput(`Monaco indisponível (${error.message}). Usando o editor leve.`, 'warn');
      }
    });
    if (token !== editorInitToken) {
      next?.dispose?.();
      return;
    }
    const previous = editor;
    editor = next;
    previous?.dispose?.();
    applySettings();
    syncEditor();
    refreshProblems();
    renderStatus();
    const engineLabel = editor.engine === 'monaco' ? 'Monaco (motor do VS Code)' : 'editor leve';
    addOutput(`Motor do editor: ${engineLabel}${pref === 'auto' ? ' (escolha automática)' : ''}.`, 'success');
    if (announce) toast(`Editor recarregado: ${engineLabel}.`, 'success');
    updateEditorVisibility();
  } catch (error) {
    addOutput(`Falha ao iniciar o editor: ${error.message}`, 'error');
  } finally {
    editorLoading = false;
    if (pendingEditorSetup) {
      pendingEditorSetup = false;
      window.setTimeout(() => setupEditor({ announce }), 0);
    }
  }
}

async function enterApp() {
  $('welcomeScreen')?.classList.add('hidden');
  $('appShell')?.classList.remove('hidden');

  applySettings();
  applyUiState();
  renderAll();
  syncSettingsForm();
  renderProfile();
  bindStaticEvents();
  setupMonacoTutorHandler();
  renderTerminal();

  addOutput('Estúdio iniciado. Dicas locais ativas; verificação usa o motor de IA configurado.');
  refreshKnowledge();
  refreshThemes();
  refreshHealth();
  updateStatusOnline();

  if (!editor) {
    await setupEditor();
  }

  renderAll();
  syncSettingsForm();
  restoreSplitIfNeeded();
  window.setTimeout(() => {
    const essay = activeEssay();
    if (essay) editor?.focusLine?.(1);
    else $('emptyNewEssayBtn')?.focus();
  }, 120);
}

function renderProfile() {
  const profile = state.profile;
  const el = $('profileCard');
  if (!el || !profile) return;

  const initials = String(profile.name || '?')
    .trim()
    .slice(0, 2)
    .toUpperCase();
  const analyzed = state.essays.filter((e) => e.lastAnalysis);
  const completeScores = analyzed
    .map((e) => e.lastAnalysis?.metricas_sistema)
    .filter((m) => m && m.nota_total != null && Number.isFinite(Number(m.nota_total)))
    .map((m) => Number(m.nota_total));
  const best = completeScores.length ? Math.max(...completeScores) : null;

  el.innerHTML = `<div class="profile-avatar">${escapeHtml(initials)}</div>
    <div>
      <div class="profile-name">${escapeHtml(profile.name)}</div>
      <div class="profile-level">Nível ${escapeHtml(levelLabel(profile.level))} · ${escapeHtml(
    levelShort(profile.level)
  )}</div>
    </div>
    <div class="profile-stats">
      ${state.essays.length} arquivo(s) de redação<br>
      ${analyzed.length} verificação(ões) · melhor nota ${best != null ? `${best}/1000` : '—'}
    </div>`;

}

/* ------------------------------------------------------------------ */
/* Temas e provedores                                                  */
/* ------------------------------------------------------------------ */

async function refreshThemes() {
  try {
    const data = await api.themes();
    if (Array.isArray(data?.themes) && data.themes.length > 0) {
      themes = data.themes.map((t) => ({
        id: t.id ?? null,
        slug: t.slug || '',
        titulo: t.titulo,
        eixo_tematico: t.eixo_tematico || 'Tema oficial ENEM',
        ano_referencia: t.ano_referencia ?? null
      }));
      addOutput(`Temas carregados (${themes.length}) via ${data.source || 'servidor'}.`);
    }
  } catch (error) {
    addOutput(`Não foi possível carregar os temas: ${error.message}`, 'warn');
  }
  renderThemeList();
}

async function refreshHealth() {
  try {
    const data = await api.health();
    online = true;
    if (Array.isArray(data?.ai?.providers)) {
      providers = data.ai.providers;
    }
    if (data?.ai?.activeProvider) {
      activeProviderId = data.ai.activeProvider;
    }
    syncSettingsForm();
    const webhook = data?.webhook?.configured;
    addOutput(
      `Servidor conectado · banco ${data?.database?.engine || '?'} ${
        data?.database?.connected ? 'OK' : 'indisponível'
      } · webhook ${webhook ? 'configurado' : 'desligado'}.`,
      'success'
    );
    if (data?.database?.ephemeral) {
      addOutput(
        'Atenção: o banco SQLite está em armazenamento efêmero — contas podem ser perdidas ao reiniciar o serviço. Em produção, configure MySQL (DATABASE_URL) ou disco persistente.',
        'warn'
      );
    }
  } catch (error) {
    online = false;
    addOutput(`Servidor indisponível: ${error.message}`, 'error');
  }
  updateStatusOnline();
}

function updateStatusOnline() {
  const el = document.querySelector('.status-online');
  if (el) {
    if (online === null) {
      el.textContent = '● Tutor…';
      el.style.color = '#d7f5df';
    } else if (online) {
      el.textContent = '● Tutor online';
      el.style.color = '#d7f5df';
    } else {
      el.textContent = '● Tutor offline';
      el.style.color = '#ffd0c8';
    }
  }
}

function renderThemeList() {
  const el = $('themeList');
  if (!el) return;
  const essay = activeEssay();
  const current = $('currentThemeLabel');
  if (current) {
    current.textContent = essay ? `Atual: ${essay.theme}` : 'Nenhuma redação ativa';
    current.title = essay?.theme || '';
  }
  el.innerHTML = themes
    .map((theme) => {
      const active =
        essay &&
        ((essay.themeId && String(essay.themeId) === String(theme.id)) ||
          (!essay.themeId && essay.theme === theme.titulo));
      return `<button class="theme-card ${active ? 'active' : ''}" data-theme-id="${escapeAttr(
        theme.id ?? ''
      )}">
          <span class="theme-card-top">
            <span class="theme-year">${theme.ano_referencia || 'LIVRE'}</span>
            <span class="theme-title">${escapeHtml(theme.titulo)}</span>
          </span>
          <span class="theme-axis">${escapeHtml(theme.eixo_tematico || '')}</span>
        </button>`;
    })
    .join('');
}

function applySettings() {
  const s = state.settings;
  document.documentElement.style.setProperty('--editor-font-size', `${s.fontSize}px`);
  if (!editor) return;
  editor.setFontSize(s.fontSize);
  editor.setMinimapEnabled(s.minimap);
  editor.setWordWrap?.(s.wordWrap !== false);
  updateEditorVisibility();
}

function syncSettingsForm() {
  const s = state.settings;
  const providerSelect = $('settingProvider');
  if (providerSelect) {
    const list = providers.length
      ? providers
      : [
          { id: 'groq', label: 'Groq Cloud' },
          { id: 'gemini', label: 'Google Gemini' },
          { id: 'openai', label: 'OpenAI' },
          { id: 'local', label: 'IA local' }
        ];
    providerSelect.innerHTML =
      `<option value="">Automático (servidor)</option>` +
      list
        .map(
          (p) =>
            `<option value="${escapeAttr(p.id)}">${escapeHtml(p.label)}${
              p.configured === false ? ' (sem chave)' : ''
            }</option>`
        )
        .join('');
    providerSelect.value = s.provider || '';
  }
  if ($('settingModel')) $('settingModel').value = s.model || '';
  if ($('settingEditorEngine')) $('settingEditorEngine').value = s.editorEngine || 'auto';
  if ($('settingLiveAi')) $('settingLiveAi').checked = Boolean(s.liveAi);
  if ($('settingLiveCoach')) $('settingLiveCoach').checked = Boolean(s.liveCoach);
  if ($('settingTutorProactive')) $('settingTutorProactive').checked = Boolean(s.tutorProactive);
  if ($('settingAutosave')) $('settingAutosave').checked = Boolean(s.autosave);
  if ($('settingMinimap')) $('settingMinimap').checked = Boolean(s.minimap);
  if ($('settingWordWrap')) $('settingWordWrap').checked = s.wordWrap !== false;
  if ($('settingWebhook')) $('settingWebhook').checked = Boolean(s.recordToSheets);
  if ($('settingMotivators')) $('settingMotivators').value = s.motivators || '';
  if ($('settingFontSize')) $('settingFontSize').value = s.fontSize;
  if ($('settingFontSizeValue')) $('settingFontSizeValue').textContent = `${s.fontSize}px`;
}

/* ------------------------------------------------------------------ */
/* Arquivos e abas                                                     */
/* ------------------------------------------------------------------ */

function renderAll() {
  renderFileTree();
  renderTabs();
  renderToolbar();
  renderThemeList();
  renderChat();
  refreshProblems();
  renderMetrics();
  renderStatus();
  renderOutline();
  renderVersions();
  renderExtensions();
  renderTutorLive();
  renderSplit();
  renderTerminal();
  if (activeViewModal?.view === 'stats') renderStats();
  if (activeViewModal?.view === 'search') renderSearchResults();
}

function renderFileTree() {
  const el = $('fileTree');
  if (!el) return;
  if (state.essays.length === 0) {
    el.innerHTML = '<div class="empty-state" style="padding:10px 4px;text-align:left">Nenhuma redação ainda.<br>Use o + para criar o primeiro arquivo.</div>';
    return;
  }
  el.innerHTML = state.essays
    .map((essay) => {
      const active = essay.id === state.activeEssayId;
      const total = essay.lastAnalysis?.metricas_sistema?.nota_total;
      return `<button class="file-item ${active ? 'active' : ''}" data-essay-id="${escapeAttr(essay.id)}">
          ${icons.file}
          <span class="file-item-body">
            <span class="file-name">${escapeHtml(essay.fileName)}</span>
            <span class="file-sub">${escapeHtml(stageShort(essay.stage))}${
        total ? ` · ${total}/1000` : ` · ${countWords(essay.text)} palavras`
      }</span>
          </span>
          <span class="file-delete" data-delete-id="${escapeAttr(essay.id)}" title="Excluir">${icons.trash}</span>
        </button>`;
    })
    .join('');
}

function renderTabs() {
  const el = $('tabs');
  if (!el) return;
  const open = state.openEssayIds
    .map((id) => state.essays.find((e) => e.id === id))
    .filter(Boolean);

  if (open.length === 0) {
    el.innerHTML = '<span class="tabs-empty">Nenhum arquivo aberto · Ctrl+N para começar</span>';
    return;
  }

  el.innerHTML = open
    .map((essay) => {
      const active = essay.id === state.activeEssayId;
      return `<div class="tab ${active ? 'active' : ''}" data-tab-id="${escapeAttr(essay.id)}" role="tab" tabindex="0">
          ${icons.file}
          <span class="tab-name">${escapeHtml(essay.fileName)}</span>
          <button class="tab-close" data-close-id="${escapeAttr(essay.id)}" title="Fechar">${icons.close}</button>
        </div>`;
    })
    .join('');
}

function renderToolbar() {
  syncToolbar();
  const essay = activeEssay();
  const verifyBtn = $('verifyBtn');
  if (verifyBtn) verifyBtn.disabled = !essay || busy.verify;
}

function syncToolbar() {
  const essay = activeEssay();
  const stageSelect = $('stageSelect');

  if (stageSelect && stageSelect.options.length === 0) {
    stageSelect.innerHTML = STAGES.map(
      (stage) => `<option value="${stage.id}">${escapeHtml(stage.label)}</option>`
    ).join('');
  }
  if (stageSelect) stageSelect.value = essay?.stage || 'completa';
}

function createNewEssay(options = {}) {
  const essay = createEssay({ ...options, essays: state.essays });
  state.essays.unshift(essay);
  state.openEssayIds.push(essay.id);
  state.activeEssayId = essay.id;
  resetCoachState();
  syncEditor();
  renderAll();
  persist();
  toast(`Arquivo ${essay.fileName} criado.`, 'success');
  return essay;
}

function activateEssay(id) {
  const essay = state.essays.find((e) => e.id === id);
  if (!essay) return;
  if (!state.openEssayIds.includes(id)) state.openEssayIds.push(id);
  state.activeEssayId = id;
  resetCoachState();
  syncEditor();
  renderAll();
  persist();
  window.setTimeout(() => editor?.focusLine(1), 60);
}

function closeTab(id) {
  const index = state.openEssayIds.indexOf(id);
  if (index === -1) return;
  state.openEssayIds.splice(index, 1);
  if (state.activeEssayId === id) {
    state.activeEssayId = state.openEssayIds[state.openEssayIds.length - 1] || null;
    resetCoachState();
    syncEditor();
  }
  renderAll();
  persist();
}

function deleteEssay(id) {
  const essay = state.essays.find((e) => e.id === id);
  if (!essay) return;
  confirmDialog({
    title: 'Excluir redação',
    message: `Excluir "${essay.fileName}"? O texto e o histórico de chat deste arquivo serão removidos deste dispositivo.`,
    confirmLabel: 'Excluir',
    danger: true,
    onConfirm: () => {
      state.essays = state.essays.filter((e) => e.id !== id);
      state.openEssayIds = state.openEssayIds.filter((openId) => openId !== id);
      delete state.chatByEssay[id];
      if (state.activeEssayId === id) {
        state.activeEssayId = state.openEssayIds[state.openEssayIds.length - 1] || null;
        resetCoachState();
      }
      syncEditor();
      renderAll();
      persist();
      toast('Redação excluída.', 'success');
    }
  });
}

function ensureEssay() {
  let essay = activeEssay();
  if (!essay) {
    essay = createNewEssay({ theme: 'Tema livre ENEM', stage: 'completa' });
  }
  return essay;
}

function syncEditor() {
  const essay = activeEssay();
  const hasEssay = Boolean(essay);

  updateEditorVisibility();
  if (minimapEl() && editor?.engine === 'monaco') minimapEl().classList.add('hidden');

  if (!editor) {
    renderTutorLive();
    if (splitOpen) scheduleSplitRender();
    return;
  }
  editor.setValue(hasEssay ? essay.text : '', { cursorAtEnd: true });
  if (hasEssay) editor.updateCursor?.();
  updateEditorVisibility();
  renderTutorLive();
  if (splitOpen) scheduleSplitRender();
  window.setTimeout(() => editor?.layout?.(), 30);
}

function minimapEl() {
  return $('minimap');
}

/* ------------------------------------------------------------------ */
/* Editor                                                              */
/* ------------------------------------------------------------------ */

function handleEditorChange(value) {
  const essay = activeEssay();
  if (!essay) return;
  essay.text = value;
  touchEssay(essay);
  markDirty();
  if (currentAiCoach && lastCoachAiFingerprint !== value) {
    currentAiCoach = null;
    currentAiCoachKey = '';
  }
  renderToolbar();
  refreshProblems();
  scheduleCoachAi();
  scheduleProactiveNudge();
  scheduleSplitRender();
}

function handleCursor(cursor) {
  lastCursor = cursor;
  const wordsEl = $('statusWords');
  if (wordsEl) wordsEl.textContent = `${cursor.words} palavra${cursor.words === 1 ? '' : 's'}`;
  const linesEl = $('statusLines');
  if (linesEl) linesEl.textContent = `~${cursor.lines} linha${cursor.lines === 1 ? '' : 's'}`;
}

function focusLine(line) {
  if (!editor || !activeEssay()) return;
  editor.focusLine(line || 1);
}

/* ------------------------------------------------------------------ */
/* Problemas e dicas                                                   */
/* ------------------------------------------------------------------ */

function cleanProblemTrecho(text, trecho) {
  const clean = String(trecho || '').trim();
  if (!clean) return null;
  const source = String(text || '');
  const index = source.indexOf(clean);
  if (index < 0) return clean;
  const after = source[index + clean.length] || '';
  // Citações longas podem ser cortadas no meio de uma palavra pelo backend.
  // Mantém apenas o trecho que existe literalmente no texto, sem palavra partida.
  if (/[A-Za-zÀ-ÖØ-öø-ÿ0-9]/.test(after)) {
    const cut = clean.lastIndexOf(' ');
    if (cut > 20) return clean.slice(0, cut).trim();
  }
  return clean;
}

function mapAiProblems(metricas, text) {
  const errors = Array.isArray(metricas?.erros_categorizados) ? metricas.erros_categorizados : [];
  return errors.map((error, index) => {
    const severity =
      error.gravidade === 'grave' ? 'error' : error.gravidade === 'leve' ? 'info' : 'warning';
    const trecho = cleanProblemTrecho(text, error.trecho);
    const line = Number(error.linha) || findLineByTrecho(text, trecho);
    return {
      id: `ia_${index}_${error.codigo_erro}`,
      source: error.origem === 'sistema' ? 'sistema' : 'ia',
      severity,
      competencia: error.competencia || 'GERAL',
      code: error.codigo_erro,
      message:
        error.descricao ||
        `O trecho não atende ao critério ${error.competencia || 'avaliado'}; veja a linha indicada.`,
      hint: trecho ? `Trecho: “${trecho}”` : null,
      line: line || null,
      trecho
    };
  });
}

function dedupeProblems(list) {
  const seen = new Set();
  const result = [];
  for (const problem of list) {
    const key = `${problem.source}|${problem.code}|${problem.line}|${problem.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(problem);
  }
  const rank = { error: 0, warning: 1, info: 2 };
  return result
    .sort((a, b) => {
      const diff = (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9);
      if (diff !== 0) return diff;
      return (a.line || 0) - (b.line || 0);
    })
    .slice(0, 60);
}

function resetCoachState() {
  currentAiCoach = null;
  currentAiCoachKey = '';
  dismissedCoachKey = null;
  lastCoachAiFingerprint = '';
  lastProactiveKey = null;
  $('coachNudge')?.classList.add('hidden');
}

function refreshProblems() {
  const essay = activeEssay();
  const previousCoachKey = currentCoach?.key || '';
  if (!essay) {
    currentProblems = [];
    currentStructure = null;
    currentCoach = null;
    currentAiCoach = null;
    currentAiCoachKey = '';
    dismissedCoachKey = null;
    lastCoachAiFingerprint = '';
  } else {
    currentStructure = analyzeStructure(essay.text, essay.stage);
    const lint = lintEssay({
      text: essay.text,
      stage: essay.stage,
      connectives: knowledge.connectives || connectivesCache
    });
    const ai = [...(essay.aiProblems || []), ...(essay.liveProblems || [])].map((problem) => {
      if (!problem.trecho) return problem;
      const trecho = cleanProblemTrecho(essay.text, problem.trecho);
      if (trecho === problem.trecho) return problem;
      return {
        ...problem,
        trecho,
        hint: trecho ? `Trecho: “${trecho}”` : problem.hint
      };
    });
    currentProblems = dedupeProblems([...lint, ...ai]);
    currentCoach = buildLocalCoach({
      text: essay.text,
      stage: essay.stage,
      level: state.profile?.level || 'intermediario',
      helpLevel: Number(state.settings.helpLevel) || 1,
      problems: currentProblems,
      structure: currentStructure
    });
    const coachChanged = (currentCoach?.key || '') !== previousCoachKey;
    if (coachChanged) {
      // Um diagnóstico novo reabre o tutor, mesmo que o aluno tenha dispensado o anterior.
      dismissedCoachKey = null;
      currentAiCoach = null;
      currentAiCoachKey = '';
    }
    if (currentCoach && currentCoach.key !== currentAiCoachKey) {
      currentAiCoach = null;
      currentAiCoachKey = '';
    }
  }

  if (editor) editor.setProblems(currentProblems);
  renderProblems();
  renderStatus();
  renderOutline();
  renderTutorLive();
  if (essay) scheduleCoachAi();
}

function renderProblems() {
  const el = $('problemsList');
  if (!el) return;
  const counts = countSeverities(currentProblems);
  const badge = $('problemsCount');
  if (badge) badge.textContent = String(currentProblems.length);

  if (currentProblems.length === 0) {
    const essay = activeEssay();
    const fb = essay?.lastAnalysis?.feedback_aluno;
    if (essay) {
      const message = fb?.diagnostico_resumido
        ? escapeHtml(fb.diagnostico_resumido)
        : 'Nenhum problema evidente até aqui. Continue escrevendo e verifique com o tutor ao final.';
      const next = fb?.proximo_passo
        ? `<br><strong>Próximo passo:</strong> ${escapeHtml(fb.proximo_passo)}`
        : '';
      el.innerHTML = `<div class="empty-state" style="text-align:left">${message}${next}</div>`;
    } else {
      el.innerHTML =
        '<div class="empty-state">Abra ou crie uma redação para receber apontamentos por linha.</div>';
    }
    return;
  }

  el.innerHTML = currentProblems
    .map((problem) => {
      const iconName =
        problem.severity === 'error' ? 'error' : problem.severity === 'warning' ? 'warning' : 'info';
      return `<button class="problem-item" data-problem-id="${escapeAttr(problem.id)}">
          <span class="problem-icon ${escapeAttr(problem.severity)}">${icons[iconName]}</span>
          <span class="problem-main">
            <span class="problem-message">${escapeHtml(problem.message)}</span>
            ${problem.hint ? `<span class="problem-hint">${escapeHtml(problem.hint)}</span>` : ''}
          </span>
          <span class="problem-side">
            ${
              problem.competencia && problem.competencia !== 'GERAL'
                ? `<span class="comp-badge">${escapeHtml(problem.competencia)}</span>`
                : ''
            }
            ${problem.line ? `<span class="line-badge">Ln ${problem.line}</span>` : ''}
          </span>
        </button>`;
    })
    .join('');

  const strongest = currentProblems[0];
  if (badge) {
    badge.textContent = String(currentProblems.length);
    badge.title = `${counts.errors} erro(s), ${counts.warnings} aviso(s), ${counts.infos} dica(s)`;
  }
  if (strongest) el.title = strongest.message;
}

function renderOutline() {
  const list = $('outlineList');
  const checklistEl = $('outlineChecklist');
  if (!list) return;
  const essay = activeEssay();
  const structure = essay ? currentStructure || analyzeStructure(essay.text, essay.stage) : null;
  if (!essay) {
    list.innerHTML = '<div class="empty-state" style="padding:12px;text-align:left">Abra uma redação para ver a estrutura em parágrafos, tese e repertório.</div>';
    if (checklistEl) checklistEl.innerHTML = '';
    return;
  }
  if (structure.paragraphs.length === 0) {
    list.innerHTML = `<div class="empty-state" style="padding:12px;text-align:left">Nenhum parágrafo ainda.<br>Comece pela introdução: repertório + contextualização + tese.</div>`;
  } else {
    list.innerHTML = structure.paragraphs
      .map((paragraph) => {
        const flags = [];
        if (paragraph.hasThesis) flags.push('<span class="outline-flag ok">tese</span>');
        if (paragraph.hasRepertoire) flags.push('<span class="outline-flag ok">repertório</span>');
        if (paragraph.role === 'introducao' && !paragraph.hasThesis) {
          flags.push('<span class="outline-flag warn">sem tese</span>');
        }
        if (paragraph.estimatedLines > 9) flags.push('<span class="outline-flag warn">longo</span>');
        return `<button class="outline-item" data-outline-line="${paragraph.startLine}" title="Ir para a linha ${paragraph.startLine}">
            <span class="outline-item-top">
              <span class="outline-role">${icons.paragraph}<span>${escapeHtml(paragraph.roleLabel)}</span></span>
              <span class="outline-range">Ln ${paragraph.startLine}–${paragraph.endLine}</span>
            </span>
            <span class="outline-preview">${escapeHtml(paragraph.preview || '(vazio)')}</span>
            <span class="outline-meta">
              <span>${paragraph.words} palavras · ~${paragraph.estimatedLines} linhas</span>
              ${flags.join('')}
            </span>
          </button>`;
      })
      .join('');
  }
  if (checklistEl) {
    const checklist = structureChecklist(structure);
    const extra = [];
    if (structure.hasRepertoire) extra.push({ label: 'Repertório sociocultural identificado', done: true });
    else if (structure.counts.words >= 60) extra.push({ label: 'Falta repertório sociocultural', done: false });
    if (structure.missingRoles.length > 0) {
      extra.push({
        label: `Blocos faltando: ${structure.missingRoles.map((role) => roleLabel(role)).join(', ')}`,
        done: false
      });
    }
    checklistEl.innerHTML = [...checklist, ...extra]
      .map(
        (item) =>
          `<div class="checklist-item ${item.done ? 'done' : ''}">
            <span class="checklist-mark">${item.done ? '✓' : '○'}</span>
            <span>${escapeHtml(item.label)}</span>
          </div>`
      )
      .join('');
  }
}

function renderSearchResults() {
  const el = $('searchResults');
  if (!el) return;
  const input = $('globalSearchInput');
  const query = String(input?.value || '').trim();
  const caseSensitive = Boolean($('globalSearchCase')?.checked);
  if (!query) {
    el.innerHTML = `<div class="empty-state" style="padding:14px 2px;text-align:left">Digite um termo para procurar em todas as redações.</div>`;
    return;
  }
  const needle = caseSensitive ? query : query.toLowerCase();
  const groups = [];
  let total = 0;
  for (const essay of state.essays) {
    const lines = String(essay.text || '').split('\n');
    const matches = [];
    lines.forEach((text, index) => {
      const haystack = caseSensitive ? text : text.toLowerCase();
      let from = 0;
      while (matches.length < 40) {
        const at = haystack.indexOf(needle, from);
        if (at < 0) break;
        matches.push({ line: index + 1, text, at });
        from = at + Math.max(1, needle.length);
      }
    });
    if (matches.length > 0) {
      total += matches.length;
      groups.push({ essay, matches });
    }
  }
  if (groups.length === 0) {
    el.innerHTML = `<div class="empty-state" style="padding:14px 2px;text-align:left">Nenhuma ocorrência de “${escapeHtml(query)}” nas redações.</div>`;
    return;
  }
  el.innerHTML = `<div class="search-summary">${total} ocorrência(s) em ${groups.length} redação(ões)</div>` + groups
    .map((group) => {
      const rows = group.matches
        .map((match) => {
          const hay = caseSensitive ? match.text : match.text.toLowerCase();
          const at = hay.indexOf(needle);
          const start = Math.max(0, at - 28);
          const end = Math.min(match.text.length, at + query.length + 38);
          const before = match.text.slice(start, at);
          const hit = match.text.slice(at, at + query.length);
          const after = match.text.slice(at + query.length, end);
          return `<button class="search-result" data-search-essay="${escapeAttr(group.essay.id)}" data-search-line="${match.line}">
              <span class="search-result-line">Ln ${match.line}</span>
              <span class="search-result-text">${start > 0 ? '…' : ''}${escapeHtml(before)}<mark>${escapeHtml(hit)}</mark>${escapeHtml(after)}${end < match.text.length ? '…' : ''}</span>
            </button>`;
        })
        .join('');
      return `<div class="search-group">
          <div class="search-group-head">${icons.file}<span>${escapeHtml(group.essay.fileName)}</span></div>
          ${rows}
        </div>`;
    })
    .join('');
}

function renderVersions() {
  const el = $('versionList');
  if (!el) return;
  const essay = activeEssay();
  if (!essay) {
    el.innerHTML = '<div class="empty-state" style="padding:12px;text-align:left">Abra uma redação para criar pontos de restauração.</div>';
    return;
  }
  const versions = ensureVersions(essay);
  if (versions.length === 0) {
    el.innerHTML = `<div class="empty-state" style="padding:12px;text-align:left">Nenhuma versão salva ainda.<br>Use <strong>Ctrl+S</strong> ou o botão de salvar para criar um ponto de restauração.</div>`;
    return;
  }
  el.innerHTML = versions
    .map((version, index) => {
      const isLatest = index === 0;
      const words = version.words ?? countWords(version.text || '');
      return `<div class="version-item" data-version-id="${escapeAttr(version.id)}">
          <div class="version-head">
            <span class="version-badge">${isLatest ? 'Atual' : `v${versions.length - index}`}</span>
            <span class="version-label">${escapeHtml(version.label || 'Rascunho')}</span>
            <span class="version-time">${escapeHtml(versionTime(version))}</span>
          </div>
          <div class="version-meta">${words} palavras · ${escapeHtml(stageShort(version.stage || essay.stage))} · ${escapeHtml(
            formatDate(version.at)
          )}</div>
          <div class="version-actions">
            <button class="btn-mini" data-version-diff="${escapeAttr(version.id)}" type="button">${icons.diff}<span>Comparar</span></button>
            <button class="btn-mini" data-version-restore="${escapeAttr(version.id)}" type="button">Restaurar</button>
          </div>
        </div>`;
    })
    .join('');
}

/* ------------------------------------------------------------------ */
/* Verificação                                                         */
/* ------------------------------------------------------------------ */

function buildHistory(essay) {
  return getChat(state, essay.id)
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-6)
    .map((m) => ({ role: m.role, content: String(m.content || '').slice(0, 1800) }));
}

function buildTutorMessage(result, { mode = 'chat', essay = null } = {}) {
  const fb = result.feedback_aluno || {};
  const metrics = result.metricas_sistema || {};
  const parts = [];

  if (mode === 'verify') {
    const temNotaTotal =
      metrics.nota_total != null &&
      metrics.nota_total !== '' &&
      Number.isFinite(Number(metrics.nota_total));
    if (temNotaTotal) {
      const maximo = Number(metrics.nota_maxima) || 1000;
      parts.push(`**Nota estimada: ${Number(metrics.nota_total)}/${maximo}**`);
      if (metrics.faixa_nota && metrics.confianca) {
        parts.push(
          `Faixa provável: ${metrics.faixa_nota.minimo}–${metrics.faixa_nota.maximo} (confiança ${metrics.confianca}).`
        );
      }
    } else {
      parts.push('**Avaliação parcial — sem nota total**');
      const naoAvaliadas = [];
      if (Array.isArray(metrics.partes_nao_avaliadas)) {
        const labels = {
          introducao: 'Introdução',
          desenvolvimento_1: 'Desenvolvimento 1',
          desenvolvimento_2: 'Desenvolvimento 2',
          conclusao: 'Conclusão'
        };
        for (const part of metrics.partes_nao_avaliadas) {
          naoAvaliadas.push(labels[part] || part);
        }
      }
      if (Array.isArray(metrics.competencias_nao_aplicaveis)) {
        for (const key of metrics.competencias_nao_aplicaveis) {
          const label = `${key.toUpperCase()} (não avaliado)`;
          if (!naoAvaliadas.includes(label)) naoAvaliadas.push(label);
        }
      }
      if (naoAvaliadas.length) {
        parts.push(`Não avaliado nesta rodada: ${naoAvaliadas.join(', ')}.`);
      }
    }
    if (metrics.risco_nota_zero) {
      parts.push(`⚠️ **Risco de nota zero:** ${metrics.motivo_zero || 'revise as regras de anulação.'}`);
    }
    if (fb.elogio_pontual) {
      const cite = fb.acerto_verificado && fb.trecho_acerto ? ` — “${fb.trecho_acerto}”` : '';
      parts.push(`**Ponto forte:** ${fb.elogio_pontual}${cite}`);
    }
    if (temNotaTotal && Array.isArray(metrics.competencias_parciais) && metrics.competencias_parciais.length) {
      parts.push(
        `Atenção: ${metrics.competencias_parciais.map((key) => key.toUpperCase()).join(', ')} foram avaliadas apenas em parte do texto.`
      );
    }
  }

  if (result.mensagem_tutor) {
    parts.push(result.mensagem_tutor);
  } else if (fb.diagnostico_resumido) {
    parts.push(fb.diagnostico_resumido);
  }

  if (Array.isArray(fb.perguntas_socraticas) && fb.perguntas_socraticas.length > 0) {
    parts.push(`**Perguntas para você pensar:**\n${fb.perguntas_socraticas.map((q) => `- ${q}`).join('\n')}`);
  }

  if (fb.proximo_passo) parts.push(`**Próximo passo:** ${fb.proximo_passo}`);
  if (fb.foco_prioritario && fb.foco_prioritario !== 'GERAL') {
    parts.push(`Foco prioritário: ${fb.foco_prioritario}`);
  }
  if (mode === 'verify' && essay) {
    parts.push('Apontei os detalhes no painel Problemas e na aba Nota, com linha e trecho.');
  }

  return parts.filter(Boolean).join('\n\n') || 'Vamos revisar juntos? Conte o que você quer melhorar primeiro.';
}

async function runVerify() {
  const essay = activeEssay();
  if (!essay) {
    toast('Crie uma redação antes de verificar.', 'warning');
    return;
  }
  if (busy.verify) return;

  const text = essay.text;
  if (!text.trim()) {
    toast('Escreva algo antes de pedir a verificação.', 'warning');
    return;
  }
  if (estimateLines(text) < 8 && essay.stage === 'completa' && !isIntroductionOnly(text)) {
    toast('O texto ainda tem menos de 8 linhas. Desenvolva mais antes da nota.', 'warning', 5200);
  }

  busy.verify = true;
  const button = $('verifyBtn');
  setBusy(button, true, 'Verificando…');
  addOutput(`Verificando redação (${stageShort(essay.stage)}) com ${providerLabel(state.settings.provider)}…`);

  try {
    const result = await api.analyze({
      sessionId: essay.sessionId || undefined,
      studentName: state.profile?.name || 'Estudante',
      themeId: essay.themeId || null,
      tema: essay.theme,
      etapa: essay.stage,
      essayText: text,
      motivators: state.settings.motivators ? [state.settings.motivators] : [],
      provider: state.settings.provider || undefined,
      model: state.settings.model || undefined,
      recordToSheets: Boolean(state.settings.recordToSheets),
      nivelAluno: state.profile?.level || 'intermediario',
      nivelAjuda: state.settings.helpLevel || 1,
      mode: 'verify'
    });

    essay.sessionId = result.sessionId || essay.sessionId;
    essay.lastError = null;
    essay.previousAnalysis = essay.lastAnalysis || null;
    essay.lastAnalysis = { ...result, at: new Date().toISOString() };
    essay.aiProblems = mapAiProblems(result.metricas_sistema, text);
    essay.liveProblems = [];
    const rawTotal = result.metricas_sistema?.nota_total;
    const hasTotal = rawTotal != null && rawTotal !== '' && Number.isFinite(Number(rawTotal));
    const total = hasTotal ? Number(rawTotal) : null;
    const maximo = hasTotal ? Number(result.metricas_sistema?.nota_maxima) || 1000 : null;
    if (hasTotal) {
      essay.bestScore = Math.max(Number(essay.bestScore) || 0, total);
    }
    touchEssay(essay);

    pushChat(state, essay.id, {
      id: uid('msg'),
      role: 'assistant',
      content: buildTutorMessage(result, { mode: 'verify', essay }),
      at: new Date().toISOString(),
      kind: 'verify',
      provider: result.provider,
      model: result.model,
      latencyMs: result.latencyMs
    });

    addOutput(
      hasTotal
        ? `Verificação concluída: ${total}/${maximo} · ${result.provider}/${result.model || 'modelo padrão'} · ${
            result.auditoria?.evidencias?.aceitos ?? 0
          } evidência(s) válida(s) · ${Math.round(result.latencyMs || 0)} ms.`
        : `Verificação parcial concluída (sem nota total) · ${result.provider}/${result.model || 'modelo padrão'} · ${
            result.auditoria?.evidencias?.aceitos ?? 0
          } evidência(s) válida(s) · ${Math.round(result.latencyMs || 0)} ms.`,
      hasTotal ? (total >= 560 ? 'success' : 'warn') : 'warn'
    );
    if (result.persistence?.warning) addOutput(result.persistence.warning, 'warn');

    renderAll();
    openPanel('nota');
    syncEditorSelection();
    persist();
    toast(
      hasTotal
        ? `Nota estimada: ${total}/${maximo}. Veja onde perdeu pontos na aba Nota.`
        : 'Avaliação parcial concluída sem nota total. Veja o que foi e o que não foi avaliado na aba Nota.',
      hasTotal && total >= 560 ? 'success' : 'warning',
      5200
    );
  } catch (error) {
    essay.lastError = {
      message: error.message || 'Falha desconhecida ao verificar.',
      status: error.status || null,
      at: new Date().toISOString()
    };
    addOutput(`Falha na verificação: ${error.message}`, 'error');
    toast(error.message, 'error', 6000);
    if (error.status === 429) {
      toast('Muitas chamadas em pouco tempo. Aguarde um minuto e tente novamente.', 'warning', 6000);
    }
    renderMetrics();
    openPanel('nota');
    persist();
  } finally {
    busy.verify = false;
    setBusy(button, false);
    renderToolbar();
    scheduleCoachAi();
  }
}

function syncEditorSelection() {
  if (editor) editor.setProblems(currentProblems);
}

/* ------------------------------------------------------------------ */
/* Chat / tutor                                                        */
/* ------------------------------------------------------------------ */

function openChat() {
  state.ui.chatOpen = true;
  const workbench = $('workbench');
  workbench.classList.remove('chat-closed');
  if (window.innerWidth <= 980) workbench.classList.remove('mobile-sidebar');
  applyLayoutWidths();
  updateLayoutButtons();
  renderChat();
  persist();
  window.setTimeout(() => $('chatInput').focus(), 60);
}

function toggleChat() {
  state.ui.chatOpen = !state.ui.chatOpen;
  const workbench = $('workbench');
  workbench.classList.toggle('chat-closed', !state.ui.chatOpen);
  if (state.ui.chatOpen && window.innerWidth <= 980) {
    workbench.classList.remove('mobile-sidebar');
  }
  applyLayoutWidths();
  updateLayoutButtons();
  persist();
  if (state.ui.chatOpen) {
    renderChat();
    window.setTimeout(() => $('chatInput').focus(), 60);
  }
}

function initResizer(handleId, kind) {
  const handle = $(handleId);
  const workbench = $('workbench');
  if (!handle || !workbench) return;
  const limits = LAYOUT_LIMITS[kind];
  const cssVar = kind === 'sidebar' ? '--sidebar-width' : '--chat-width';
  let startX = 0;
  let startWidth = limits.default;

  const applyWidth = (next) => {
    if (kind === 'sidebar') state.ui.sidebarWidth = next;
    else state.ui.chatWidth = next;
    workbench.style.setProperty(cssVar, `${next}px`);
  };

  const onMove = (event) => {
    const delta = kind === 'sidebar' ? event.clientX - startX : startX - event.clientX;
    applyWidth(clampPanelWidth(kind, startWidth + delta));
  };

  const stop = (event) => {
    if (!handle.classList.contains('dragging')) return;
    handle.classList.remove('dragging');
    document.body.classList.remove('layout-resizing');
    if (handle.hasPointerCapture?.(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
    applyLayoutWidths();
    persist();
  };

  handle.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    startWidth = clampPanelWidth(
      kind,
      kind === 'sidebar' ? state.ui.sidebarWidth : state.ui.chatWidth
    );
    startX = event.clientX;
    applyWidth(startWidth);
    handle.classList.add('dragging');
    document.body.classList.add('layout-resizing');
    try {
      if (handle.setPointerCapture) handle.setPointerCapture(event.pointerId);
    } catch {
      /* alguns navegadores/eventos sintéticos não têm ponteiro ativo */
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  });

  handle.addEventListener('dblclick', () => {
    applyWidth(clampPanelWidth(kind, limits.default));
    persist();
  });

  handle.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.shiftKey ? 48 : 16;
    const current =
      kind === 'sidebar' ? Number(state.ui.sidebarWidth) || limits.default : Number(state.ui.chatWidth) || limits.default;
    const grow = kind === 'sidebar' ? event.key === 'ArrowRight' : event.key === 'ArrowLeft';
    applyWidth(clampPanelWidth(kind, current + (grow ? step : -step)));
    applyLayoutWidths();
    persist();
  });
}

function renderChat() {
  const panel = $('chatPanel');
  if (!panel) return;
  $('workbench').classList.toggle('chat-closed', !state.ui.chatOpen);

  const essay = activeEssay();
  const messages = getChat(state, essay?.id);
  const container = $('chatMessages');
  const helpSelect = $('helpLevelSelect');
  if (helpSelect) helpSelect.value = String(state.settings.helpLevel || 1);

  if (!container) return;

  if (messages.length === 0) {
    container.innerHTML = `<div class="chat-welcome">
        <strong>Seu copiloto socrático</strong>
        Eu não escrevo a redação por você. Faço perguntas, aponto linhas e mostro onde estão os pontos perdidos.
        <br><br>Comece contando o que está travando: tese, repertório, argumento ou conclusão.
      </div>`;
  } else {
    container.innerHTML = messages
      .map((message) => {
        if (message.role === 'user') {
          return `<div class="chat-msg user">
              <div class="chat-bubble">${richText(message.content)}</div>
              <div class="chat-meta">Você • ${escapeHtml(formatTime(message.at))}</div>
            </div>`;
        }
        const meta = ['Tutor', formatTime(message.at)].filter(Boolean).join(' • ');
        return `<div class="chat-msg assistant ${message.kind === 'error' ? 'error' : ''}">
            <div class="chat-bubble">${richText(message.content)}</div>
            <div class="chat-meta">${escapeHtml(meta)}</div>
          </div>`;
      })
      .join('');
  }

  if (busy.chat) {
    container.innerHTML += `<div class="chat-msg assistant chat-typing">
        <div class="chat-bubble"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></div>
        <div class="chat-meta">Tutor pensando…</div>
      </div>`;
  }

  container.scrollTop = container.scrollHeight;
  renderSuggestions();
}

function renderSuggestions() {
  const el = $('chatSuggestions');
  if (!el) return;
  const essay = activeEssay();
  const stage = essay?.stage || 'completa';
  const level = state.profile?.level || 'intermediario';

  let suggestions;
  if (level === 'iniciante' && (!essay || countWords(essay.text) < 25)) {
    suggestions = [
      'Quero começar do zero',
      'Como é a estrutura de 4 parágrafos?',
      'Como faço a tese da introdução?',
      'O que é repertório legitimado?'
    ];
  } else if (stage === 'introducao') {
    suggestions = ['Minha tese tem dois eixos?', 'Que repertório combina com o tema?', 'Como contextualizar sem clichê?'];
  } else if (stage === 'desenvolvimento') {
    suggestions = ['Meu argumento tem causa e consequência?', 'Como usar repertório de forma produtiva?', 'Meu D2 está repetindo o D1?'];
  } else if (stage === 'conclusao') {
    suggestions = ['Quais são os 5 elementos da C5?', 'Minha proposta está completa?', 'Como retomar a tese no final?'];
  } else {
    suggestions = ['Como começo a introdução?', 'Meu D2 está fraco?', 'Como fechar a conclusão com C5?'];
  }

  el.innerHTML = suggestions
    .map((s) => `<button class="suggestion-chip" data-suggestion="${escapeAttr(s)}">${escapeHtml(s)}</button>`)
    .join('');
}

async function sendChatMessage(rawText, { mode = 'chat', display = null, silent = false } = {}) {
  const text = String(rawText || '').trim();
  if (!text) return;
  if (busy.chat) {
    toast('Aguarde a resposta anterior do tutor.', 'warning');
    return;
  }

  const essay = ensureEssay();
  const now = new Date().toISOString();

  pushChat(state, essay.id, {
    id: uid('msg'),
    role: 'user',
    content: display || text,
    at: now
  });

  openChat();
  busy.chat = true;
  renderChat();
  renderToolbar();
  setBusy($('chatSendBtn'), true, '');
  $('chatPanel').classList.add('is-busy');
  addOutput(`Pergunta enviada ao tutor (modo ${mode}).`);

  try {
    const result = await api.analyze({
      sessionId: essay.sessionId || undefined,
      studentName: state.profile?.name || 'Estudante',
      themeId: essay.themeId || null,
      tema: essay.theme,
      etapa: essay.stage,
      essayText: essay.text,
      question: text,
      history: buildHistory(essay).slice(0, -1),
      provider: state.settings.provider || undefined,
      model: state.settings.model || undefined,
      recordToSheets: false,
      nivelAluno: state.profile?.level || 'intermediario',
      nivelAjuda: state.settings.helpLevel || 1,
      mode
    });

    essay.sessionId = result.sessionId || essay.sessionId;
    pushChat(state, essay.id, {
      id: uid('msg'),
      role: 'assistant',
      content: buildTutorMessage(result, { mode }),
      at: new Date().toISOString(),
      kind: mode,
      provider: result.provider,
      model: result.model,
      latencyMs: result.latencyMs
    });

    addOutput(`Tutor respondeu em ${Math.round(result.latencyMs || 0)} ms.`, 'success');
    if (!silent) {
      // mensagem curta apenas para dar feedback de envio
      setSaveIndicator('saving');
    }
  } catch (error) {
    pushChat(state, essay.id, {
      id: uid('msg'),
      role: 'assistant',
      content: `Não consegui falar com o tutor agora: ${error.message}\n\nVerifique sua conexão e o provedor de IA nas configurações.`,
      at: new Date().toISOString(),
      kind: 'error'
    });
    addOutput(`Erro no chat: ${error.message}`, 'error');
    toast(error.message, 'error', 6000);
  } finally {
    busy.chat = false;
    setBusy($('chatSendBtn'), false);
    $('chatPanel').classList.remove('is-busy');
    renderChat();
    renderToolbar();
    persist();
  }
}

function handleChatSend() {
  const input = $('chatInput');
  const value = input.value.trim();
  if (!value) return;
  input.value = '';
  input.style.height = 'auto';
  sendChatMessage(value);
}

function runLesson() {
  const essay = ensureEssay();
  const level = state.profile?.level || 'intermediario';
  const question = `Quero começar do zero. Sou nível ${levelLabel(level)}. Ensina a estrutura e o primeiro passo para a etapa "${stageLabel(
    essay.stage
  )}" de uma redação sobre "${essay.theme}", sem escrever o texto por mim.`;
  const display = 'Quero começar do zero com o tutor.';
  addOutput('Aula solicitada: estrutura e primeiro passo, sem escrever a redação.', 'info');
  sendChatMessage(question, { mode: 'aula', display });
}

/* ------------------------------------------------------------------ */
/* Métricas                                                            */
/* ------------------------------------------------------------------ */

function renderMetrics() {
  const el = $('metricsView');
  if (!el) return;
  const essay = activeEssay();
  const analysis = essay?.lastAnalysis;

  if (!analysis) {
    if (essay?.lastError) {
      el.innerHTML = `<div class="metric-error-state">
        <div class="section-title">FALHA NA ÚLTIMA VERIFICAÇÃO</div>
        <p>${escapeHtml(essay.lastError.message || 'Erro desconhecido ao verificar.')}</p>
        <p class="hint">${escapeHtml(formatDate(essay.lastError.at))}${
        essay.lastError.status ? ` · HTTP ${essay.lastError.status}` : ''
      }</p>
        <button class="btn btn-primary" data-retry-verify>Tentar de novo</button>
      </div>`;
      return;
    }
    el.innerHTML = `<div class="empty-state">${
      essay
        ? 'Ainda não há verificação deste arquivo. Clique em <strong>Verificar com tutor</strong> para receber nota por competência, linha e trecho.'
        : 'Crie uma redação e verifique para ver a nota estimada por competência.'
    }</div>`;
    return;
  }

  const m = analysis.metricas_sistema || {};
  const fb = analysis.feedback_aluno || {};
  const hasTotal =
    m.nota_total != null && m.nota_total !== '' && Number.isFinite(Number(m.nota_total));
  const total = hasTotal ? Number(m.nota_total) : null;
  const maximo = hasTotal ? Number(m.nota_maxima) || 1000 : 0;
  const cls = hasTotal ? scoreClass(total) : 'partial';
  const errors = Array.isArray(m.erros_categorizados) ? m.erros_categorizados : [];
  const elements = m.elementos_c5_presentes || {};
  const naoAplicaveis = new Set([
    ...(m.competencias_nao_aplicaveis || []),
    ...Object.entries(m.aplicabilidade || {})
      .filter(([, value]) => value === 'na')
      .map(([key]) => key)
  ]);
  const partesNaoAvaliadas = Array.isArray(m.partes_nao_avaliadas) ? m.partes_nao_avaliadas : [];
  const partLabels = {
    introducao: 'Introdução',
    desenvolvimento_1: 'Desenvolvimento 1',
    desenvolvimento_2: 'Desenvolvimento 2',
    conclusao: 'Conclusão'
  };

  const prevAnalysis = essay.previousAnalysis;
  const prev = prevAnalysis?.metricas_sistema;
  const prevHasTotal =
    prev && prev.nota_total != null && prev.nota_total !== '' && Number.isFinite(Number(prev.nota_total));
  const prevStage = prevAnalysis?.etapa_efetiva || prevAnalysis?.etapa;
  const currStage = analysis.etapa_efetiva || m.etapa_efetiva || analysis.etapa;
  const prevComparable = Boolean(prevHasTotal && hasTotal && prevStage === currStage);
  const deltaFor = (key) => {
    if (!prevComparable || prev[key] == null || m[key] == null) return null;
    return Number(m[key]) - Number(prev[key]);
  };

  let evolucao = '';
  if (prevComparable) {
    const delta = total - (Number(prev.nota_total) || 0);
    const sinal = delta > 0 ? `+${delta}` : String(delta);
    const cls2 = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
    evolucao = `<span class="evolution ${cls2}">Evolução: ${prev.nota_total} → ${total} (${sinal})</span>`;
  }

  const bars = COMPETENCIES.map((comp) => {
    const key = comp.key.replace('nota_', '');
    const status = m.aplicabilidade?.[key];
    if (naoAplicaveis.has(key) || m[comp.key] == null || status === 'na') {
      return `<div class="comp-row na">
        <span>${escapeHtml(comp.label)}</span>
        <span class="comp-bar"><span class="comp-fill na" style="width:0%"></span></span>
        <span class="comp-value">não avaliado</span>
      </div>`;
    }
    const value = Number(m[comp.key]) || 0;
    const pct = Math.max(0, Math.min(100, (value / 200) * 100));
    const barClass = value === 200 ? 'good' : value >= 120 ? 'mid' : 'bad';
    const delta = deltaFor(comp.key);
    const deltaHtml =
      delta == null || delta === 0
        ? ''
        : `<span class="comp-delta ${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '+' : ''}${delta}</span>`;
    const parcialHtml =
      status === 'parcial' ? '<span class="comp-delta flat">parcial</span>' : '';
    return `<div class="comp-row">
        <span>${escapeHtml(comp.label)}</span>
        <span class="comp-bar"><span class="comp-fill ${barClass}" style="width:${pct}%"></span></span>
        <span class="comp-value">${value}/200${parcialHtml}${deltaHtml}</span>
      </div>`;
  }).join('');

  let mudancasBlock = '';
  if (prevComparable) {
    const changes = COMPETENCIES.map((comp) => ({
      label: comp.label,
      delta: deltaFor(comp.key)
    })).filter((item) => item.delta);
    mudancasBlock = `<div>
      <div class="section-title">O QUE MUDOU DESDE A ÚLTIMA VERSÃO</div>
      <div class="change-list">${
        changes.length
          ? changes
              .map(
                (item) => `<div class="change-item ${item.delta > 0 ? 'up' : 'down'}">
                  <span class="change-arrow">${item.delta > 0 ? '▲' : '▼'}</span>
                  <span>${escapeHtml(item.label)}</span>
                  <strong>${item.delta > 0 ? '+' : ''}${item.delta}</strong>
                </div>`
              )
              .join('')
          : '<div class="empty-state" style="padding:6px">As notas por competência ficaram iguais.</div>'
      }</div>
    </div>`;
  }

  const motivos = Array.isArray(m.motivos_nota_zero) ? m.motivos_nota_zero : [];
  const erroAnterior = essay.lastError
    ? `<div class="metric-error-state">
        <strong>Última tentativa falhou:</strong>
        <span>${escapeHtml(essay.lastError.message || 'Erro desconhecido ao verificar.')}</span>
        <button class="btn btn-primary" data-retry-verify>Tentar de novo</button>
      </div>`
    : '';
  const risk = m.risco_nota_zero
    ? `<div class="risk-banner"><strong>Risco de nota zero:</strong> ${escapeHtml(
        m.motivo_zero || 'regra de anulação identificada'
      )}. Corrija antes da versão final.</div>`
    : motivos.length > 0
      ? `<div class="risk-banner soft"><strong>Atenção:</strong> ${escapeHtml(
          motivos.map((motivo) => motivo.mensagem).join(' ')
        )}</div>`
      : '';

  const c5Pills = Object.entries(C5_LABELS)
    .map(([key, label]) => {
      const present = Boolean(elements[key]);
      return `<span class="pill ${present ? 'ok' : 'miss'}">${present ? '✓' : '✕'} ${escapeHtml(label)}</span>`;
    })
    .join('');
  const c5Aplicavel = !naoAplicaveis.has('c5') && m.nota_c5 != null;
  const c5Block = c5Aplicavel
    ? `<div>
      <div class="section-title">PROPOSTA DE INTERVENÇÃO (C5)</div>
      <div class="pill-row">${c5Pills}</div>
    </div>`
    : `<div class="empty-state" style="padding:8px">C5: não avaliado nesta etapa — não há conclusão para avaliar.</div>`;

  const coesao = m.coesao;
  let coesaoBlock = '';
  if (coesao && Array.isArray(coesao.usados)) {
    const usados = coesao.usados
      .map(
        (item) => `<button class="pill ok cohesion-pill" data-focus-line="${item.linha || ''}" title="Ir para a linha ${
          item.linha || '?'
        }">P${item.paragrafo} · ${escapeHtml(item.operador)}</button>`
      )
      .join('');
    const faltando = (coesao.sem_operador || [])
      .map(
        (item) => `<button class="pill miss cohesion-pill" data-focus-line="${item.linha || ''}" title="Parágrafo sem operador interparágrafo">P${
          item.paragrafo
        } sem operador</button>`
      )
      .join('');
    const repetidos = (coesao.repetidos || []).length
      ? `<div class="cohesion-warn">Repetido: ${coesao.repetidos
          .map((opener) => escapeHtml(opener))
          .join(', ')}. Varie a relação lógica entre os parágrafos.</div>`
      : '';
    coesaoBlock = `<div>
      <div class="section-title">COESÃO (C4)</div>
      <div class="pill-row">${
        usados || '<span class="pill miss">Nenhum operador interparágrafo detectado</span>'
      }</div>
      ${faltando ? `<div class="pill-row">${faltando}</div>` : ''}
      ${repetidos}
    </div>`;
  }

  const errorRows =
    errors.length === 0
      ? `<div class="empty-state" style="padding:8px;text-align:left">${escapeHtml(
          fb.diagnostico_resumido || 'Nenhum erro categorizado pelo tutor: o parágrafo avaliado está bom.'
        )}${fb.proximo_passo ? `<br><strong>Próximo passo:</strong> ${escapeHtml(fb.proximo_passo)}` : ''}</div>`
      : errors
          .map((error, index) => {
            const line = Number(error.linha) || findLineByTrecho(essay.text, error.trecho);
            const origem = error.origem === 'sistema' ? 'Sistema' : 'IA';
            return `<button class="metric-error" data-error-index="${index}">
                ${
                  line
                    ? `<span class="line-badge">Ln ${line}</span>`
                    : '<span class="line-badge">—</span>'
                }
                <span class="comp-badge">${escapeHtml(error.competencia || 'GERAL')}</span>
                <span class="source-badge ${error.origem === 'sistema' ? '' : 'ia'}">${origem}</span>
                <span class="metric-error-text">${escapeHtml(error.descricao || '')}${
              error.trecho ? ` <span style="color:#8b8b8b">“${escapeHtml(error.trecho)}”</span>` : ''
            }</span>
              </button>`;
          })
          .join('');

  const faixa =
    hasTotal && m.faixa_nota && m.confianca
      ? `<span class="confidence">Faixa provável ${m.faixa_nota.minimo}–${m.faixa_nota.maximo} · confiança ${escapeHtml(
          m.confianca
        )}</span>`
      : '';
  const auditoria = analysis.auditoria
    ? `<span class="audit">Prompt ${escapeHtml(analysis.auditoria.prompt_version || '—')} · Matriz ${escapeHtml(
        analysis.auditoria.matriz_version || '—'
      )} · ${analysis.auditoria.evidencias?.aceitos ?? 0} evidência(s)</span>`
    : '';
  const goal =
    total >= 800 ? 'Meta 800+ alcançada' : `Faltam ${Math.max(0, 800 - total)} pontos para 800`;
  const parcialNaoAvaliadas = [
    ...partesNaoAvaliadas.map((part) => partLabels[part] || part),
    ...Array.from(naoAplicaveis).map((key) => `${key.toUpperCase()} (não avaliado)`)
  ];
  const parcialBanner = hasTotal
    ? ''
    : `<div class="risk-banner soft"><strong>Avaliação parcial — sem nota total.</strong> ${
        parcialNaoAvaliadas.length
          ? `Não avaliado nesta rodada: ${escapeHtml(parcialNaoAvaliadas.join(', '))}.`
          : 'O texto ainda está incompleto; as competências ausentes não receberam zero.'
      }</div>`;

  const rank = { grave: 0, media: 1, leve: 2 };
  const prioridades = errors
    .map((error, index) => ({ error, index }))
    .sort((a, b) => (rank[a.error.gravidade] ?? 9) - (rank[b.error.gravidade] ?? 9))
    .slice(0, 3)
    .map(({ error, index }) => {
      const line = Number(error.linha) || findLineByTrecho(essay.text, error.trecho);
      return `<button class="priority-item" data-error-index="${index}">
          <span class="priority-rank">${escapeHtml(error.competencia || 'GERAL')}</span>
          <span class="priority-text">${escapeHtml(
            error.descricao || 'Problema identificado neste trecho; veja o apontamento completo.'
          )}${error.trecho ? ` <span style="color:#8b8b8b">“${escapeHtml(error.trecho)}”</span>` : ''}</span>
          ${line ? `<span class="line-badge">Ln ${line}</span>` : ''}
        </button>`;
    })
    .join('');
  const prioridadesBlock = prioridades
    ? `<div>
        <div class="section-title">PRIORIDADES DESTA RODADA</div>
        <div class="priority-list">${prioridades}</div>
      </div>`
    : '';

  const goalBlock = hasTotal
    ? `<div class="metric-goal">
      <span>${escapeHtml(goal)}</span>
      <span class="goal-bar"><span class="goal-fill" style="width:${Math.min(
        100,
        (total / Math.max(maximo, 1)) * 100
      )}%"></span></span>
    </div>`
    : '';

  el.innerHTML = `<div class="score-hero">
      <div class="score-big ${cls}">${hasTotal ? total : '—'}</div>
      <div class="score-caption">
        <strong>${hasTotal ? `Nota estimada / ${maximo}` : 'Sem nota total (avaliação parcial)'}</strong>
        <span>${escapeHtml(stageLabel(analysis.etapa_efetiva || m.etapa_efetiva || essay.stage))}</span>
        ${faixa}
        ${evolucao}
      </div>
      <div class="score-meta">
        ${escapeHtml(formatDate(analysis.at))}
      </div>
    </div>

    ${erroAnterior}

    ${parcialBanner}

    ${risk}

    ${prioridadesBlock}

    ${mudancasBlock}

    <div class="comp-rows">${bars}</div>

    ${c5Block}

    ${coesaoBlock}

    <div>
      <div class="section-title">ONDE PERDEU PONTOS</div>
      <div class="metric-errors">${errorRows}</div>
    </div>

    ${goalBlock}

    <div class="metric-footnote">
      <span>${
        hasTotal
          ? 'Nota formativa estimada por IA, não é correção oficial do INEP.'
          : 'Avaliação parcial: o que falta foi marcado como não avaliado, não como zero.'
      }</span>
      ${auditoria}
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Estatísticas                                                        */
/* ------------------------------------------------------------------ */

function renderStats() {
  const summary = $('statsSummary');
  const errorsEl = $('statsErrors');
  const competenciesEl = $('statsCompetencies');
  if (!summary || !errorsEl) return;

  const analyzed = state.essays.filter((e) => e.lastAnalysis);
  if (analyzed.length === 0) {
    summary.innerHTML = '<div class="stat-card" style="grid-column:1/-1"><span>Verificações</span><strong>0</strong></div>';
    if (competenciesEl) competenciesEl.innerHTML = '<span class="muted">Sem dados ainda.</span>';
    errorsEl.innerHTML = '<div class="empty-state" style="padding:10px 0;text-align:left">Verifique uma redação para gerar estatísticas locais.</div>';
    return;
  }

  const completas = analyzed.filter((e) => {
    const m = e.lastAnalysis?.metricas_sistema;
    if (!m || m.nota_total == null || m.nota_total === '' || !Number.isFinite(Number(m.nota_total))) {
      return false;
    }
    const stage = e.lastAnalysis?.etapa_efetiva || e.lastAnalysis?.etapa || e.stage;
    return stage === 'completa' && m.avaliacao_completa !== false;
  });
  const totals = completas
    .map((e) => Number(e.lastAnalysis?.metricas_sistema?.nota_total))
    .filter((value) => Number.isFinite(value));
  const best = totals.length ? Math.max(...totals) : null;
  const avg = totals.length
    ? Math.round(totals.reduce((sum, value) => sum + value, 0) / totals.length)
    : null;

  summary.innerHTML = `<div class="stat-card"><span>Verificações</span><strong>${analyzed.length}</strong></div>
    <div class="stat-card"><span>Melhor nota</span><strong>${best != null ? best : '—'}</strong></div>
    <div class="stat-card"><span>Média (completas)</span><strong>${avg != null ? avg : '—'}</strong></div>
    <div class="stat-card"><span>Arquivos</span><strong>${state.essays.length}</strong></div>`;

  if (competenciesEl) {
    const averages = COMPETENCIES.map((comp) => {
      const values = completas
        .map((essay) => essay.lastAnalysis?.metricas_sistema?.[comp.key])
        .filter((value) => value != null)
        .map(Number);
      const average = values.length
        ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
        : null;
      return { label: comp.label, key: comp.key.replace('nota_', ''), average, count: values.length };
    }).filter((item) => item.average != null);

    if (averages.length === 0) {
      competenciesEl.innerHTML = '<span class="muted">Verifique uma redação completa para ver a média por competência.</span>';
    } else {
      const weak = [...averages].sort((a, b) => a.average - b.average)[0];
      competenciesEl.innerHTML = `${averages
        .map((item) => {
          const pct = Math.max(0, Math.min(100, (item.average / 200) * 100));
          const cls = item.average === 200 ? 'good' : item.average >= 120 ? 'mid' : 'bad';
          return `<div class="stat-comp">
              <span class="stat-comp-label">${escapeHtml(item.key.toUpperCase())}</span>
              <span class="stat-bar"><span class="stat-fill ${cls}" style="width:${pct}%"></span></span>
              <strong>${item.average}</strong>
            </div>`;
        })
        .join('')}
        <div class="stats-focus">Maior dificuldade: <strong>${escapeHtml(
          weak.key.toUpperCase()
        )}</strong> (média ${weak.average}/200).</div>`;
    }
  }

  const counts = new Map();
  for (const essay of analyzed) {
    const errors = essay.lastAnalysis?.metricas_sistema?.erros_categorizados || [];
    for (const error of errors) {
      const key = `${error.competencia || 'GERAL'} · ${error.codigo_erro || 'OUTRO'}`;
      const entry = counts.get(key) || { label: key, count: 0, competencia: error.competencia || 'GERAL' };
      entry.count += 1;
      counts.set(key, entry);
    }
  }

  const top = Array.from(counts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  errorsEl.innerHTML =
    top.length === 0
      ? '<span class="muted">Nenhum erro categorizado nas verificações.</span>'
      : top
          .map(
            (item) =>
              `<div><span class="comp-badge">${escapeHtml(item.competencia)}</span> ${escapeHtml(
                item.label.split(' · ')[1] || item.label
              )} <span class="muted">(${item.count})</span></div>`
          )
          .join('');
}

async function openDashboard() {
  const { body } = openModal({
    title: 'Painel de métricas do servidor',
    body: '<div class="empty-state">Carregando…</div>',
    wide: true
  });
  try {
    const data = await api.dashboard();
    const summary = data.summary || {};
    const kpis = [
      ['Avaliações', summary.total_avaliacoes ?? 0],
      ['Média geral', summary.media_geral ?? 0],
      ['Alertas de zero', summary.alertas_zero ?? 0],
      ['Latência média', `${summary.latencia_media_ms ?? 0} ms`]
    ];

    const recent = Array.isArray(data.recent) ? data.recent : [];
    const recentRows = recent
      .slice(0, 12)
      .map(
        (row) => `<tr>
            <td>${escapeHtml(formatDate(row.created_at))}</td>
            <td>${escapeHtml(row.student_name || '')}</td>
            <td>${escapeHtml(shortTheme(row.tema || '', 40))}</td>
            <td>${escapeHtml(row.ai_provider || '')}</td>
            <td>${row.nota_total ?? '—'}</td>
          </tr>`
      )
      .join('');

    const topErros = Array.isArray(data.topErros) ? data.topErros : [];
    const errorList = topErros
      .map(
        (error) =>
          `<div><span class="comp-badge">${escapeHtml(error.competencia || 'GERAL')}</span> ${escapeHtml(
            error.codigo_erro || ''
          )} <span class="muted">(${error.ocorrencias})</span></div>`
      )
      .join('');

    body.innerHTML = `${data.connected === false ? `<div class="risk-banner">${escapeHtml(data.error || 'Banco indisponível.')}</div>` : ''}
      <div class="dashboard-grid">${kpis
        .map(
          ([label, value]) =>
            `<div class="dashboard-kpi"><span>${escapeHtml(label)}</span><strong>${escapeHtml(
              String(value)
            )}</strong></div>`
        )
        .join('')}</div>
      ${
        errorList
          ? `<h3>Erros mais recorrentes</h3><div class="stats-errors" style="margin-bottom:14px">${errorList}</div>`
          : ''
      }
      <h3>Verificações recentes</h3>
      ${
        recentRows
          ? `<div style="overflow:auto"><table class="dashboard-table"><thead><tr><th>Quando</th><th>Aluno</th><th>Tema</th><th>Motor</th><th>Nota</th></tr></thead><tbody>${recentRows}</tbody></table></div>`
          : '<div class="empty-state">Nenhuma avaliação registrada no banco.</div>'}
      <p class="hint" style="margin-top:12px">Dados agregados do banco do servidor. Podem incluir outros participantes.</p>`;
  } catch (error) {
    body.innerHTML = `<div class="risk-banner">Não foi possível carregar o painel: ${escapeHtml(error.message)}</div>`;
  }
}

/* ------------------------------------------------------------------ */
/* Painéis e status                                                    */
/* ------------------------------------------------------------------ */

function clampPanelHeight(value) {
  const editorArea = $('editorArea');
  const fallback =
    Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : PANEL_LIMITS.default;
  if (!editorArea) return Math.max(PANEL_LIMITS.min, Math.min(PANEL_LIMITS.max, Math.round(fallback)));
  const available = editorArea.clientHeight - PANEL_LIMITS.minEditorHeight;
  const max = Math.max(PANEL_LIMITS.min, Math.min(PANEL_LIMITS.max, available));
  return Math.max(PANEL_LIMITS.min, Math.min(max, Math.round(fallback)));
}

function applyPanelHeight() {
  const panel = $('bottomPanel');
  if (!panel) return;
  const height = clampPanelHeight(state.ui.panelHeight);
  state.ui.panelHeight = height;
  panel.style.setProperty('--panel-height', `${height}px`);
}

function syncPanelChrome() {
  const panel = $('bottomPanel');
  const editorArea = $('editorArea');
  const toggle = $('togglePanelBtn');
  if (!panel) return;
  const collapsed = panel.classList.contains('collapsed');
  editorArea?.classList.toggle('panel-collapsed', collapsed);
  if (toggle) {
    toggle.innerHTML = collapsed ? icons.chevronRight : icons.chevronDown;
    toggle.title = collapsed ? 'Expandir painel (Ctrl+J)' : 'Recolher painel (Ctrl+J)';
    toggle.setAttribute('aria-expanded', String(!collapsed));
  }
}

function openPanel(name) {
  if (name === 'metrics') name = 'nota';
  if (name === 'terminal' || name === 'console') {
    setView('console', { forceOpen: true });
    return;
  }
  if (name === 'output') return;
  if (name !== 'problems' && name !== 'nota') name = 'problems';
  activePanel = name;
  const panel = $('bottomPanel');
  if (!panel) return;
  state.ui.panelCollapsed = false;
  panel.classList.remove('collapsed');
  applyPanelHeight();
  syncPanelChrome();
  persist();
  document.querySelectorAll('.panel-tab').forEach((tab) => {
    const active = tab.dataset.panel === name;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.panel-view').forEach((view) => {
    view.classList.toggle('hidden', view.dataset.panelView !== name);
  });
  if (name === 'nota') renderMetrics();
  if (name === 'problems') renderProblems();
  window.setTimeout(() => editor?.layout?.(), 30);
}

function togglePanel() {
  const panel = $('bottomPanel');
  if (!panel) return;
  state.ui.panelCollapsed = !panel.classList.contains('collapsed');
  panel.classList.toggle('collapsed', state.ui.panelCollapsed);
  syncPanelChrome();
  if (!state.ui.panelCollapsed) {
    applyPanelHeight();
    if (activePanel === 'nota') renderMetrics();
    else renderProblems();
  }
  persist();
  window.setTimeout(() => editor?.layout?.(), 30);
}

function initPanelResizer() {
  const handle = $('panelResize');
  const panel = $('bottomPanel');
  if (!handle || !panel) return;
  let startY = 0;
  let startHeight = PANEL_LIMITS.default;

  const applyHeight = (next) => {
    const height = clampPanelHeight(next);
    state.ui.panelHeight = height;
    panel.style.setProperty('--panel-height', `${height}px`);
  };

  const onMove = (event) => {
    applyHeight(startHeight + (startY - event.clientY));
  };

  const stop = (event) => {
    if (!handle.classList.contains('dragging')) return;
    handle.classList.remove('dragging');
    document.body.classList.remove('layout-resizing-panel');
    if (handle.hasPointerCapture?.(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
    applyPanelHeight();
    persist();
    window.setTimeout(() => editor?.layout?.(), 30);
  };

  handle.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (panel.classList.contains('collapsed')) return;
    event.preventDefault();
    startHeight = clampPanelHeight(state.ui.panelHeight);
    startY = event.clientY;
    handle.classList.add('dragging');
    document.body.classList.add('layout-resizing-panel');
    try {
      if (handle.setPointerCapture) handle.setPointerCapture(event.pointerId);
    } catch {
      /* alguns navegadores/eventos sintéticos não têm ponteiro ativo */
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  });

  handle.addEventListener('dblclick', () => {
    applyHeight(PANEL_LIMITS.default);
    persist();
  });

  handle.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const step = event.shiftKey ? 48 : 16;
    const current = clampPanelHeight(state.ui.panelHeight);
    applyHeight(current + (event.key === 'ArrowUp' ? step : -step));
    persist();
  });
}

function renderStatus() {
  const essay = activeEssay();
  const metrics = essay?.lastAnalysis?.metricas_sistema;
  const rawTotal = metrics?.nota_total;
  const hasTotal =
    rawTotal != null && rawTotal !== '' && Number.isFinite(Number(rawTotal));
  const total = hasTotal ? Number(rawTotal) : null;
  const hasAnalysis = Boolean(essay?.lastAnalysis);
  const words = essay ? countWords(essay.text) : 0;
  const lines = essay ? estimateLines(essay.text) : 0;

  const wordsEl = $('statusWords');
  if (wordsEl) wordsEl.textContent = `${words} palavra${words === 1 ? '' : 's'}`;
  const linesEl = $('statusLines');
  if (linesEl) linesEl.textContent = `~${lines} linha${lines === 1 ? '' : 's'}`;
  const scoreEl = $('statusScore');
  if (scoreEl) {
    if (hasTotal) {
      const maximo = Number(metrics?.nota_maxima) || 1000;
      scoreEl.textContent = `Nota ${total} / ${maximo}`;
      scoreEl.title = 'Abrir nota por competência';
    } else if (hasAnalysis) {
      scoreEl.textContent = 'Avaliação parcial · sem nota total';
      scoreEl.title = 'Abrir o que foi e o que não foi avaliado';
    } else {
      scoreEl.textContent = 'Nota — / 1000';
      scoreEl.title = 'Nenhuma verificação neste arquivo';
    }
  }
  const tutorEl = $('statusTutor');
  if (tutorEl) tutorEl.title = 'Abrir/fechar tutor';
}

const VIEW_MODAL_META = {
  search: { title: 'Pesquisar nas redações' },
  outline: { title: 'Estrutura da redação' },
  history: { title: 'Histórico de versões' },
  extensions: { title: 'Extensões e repertórios' },
  stats: { title: 'Estatísticas' },
  settings: { title: 'Configurações' },
  profile: { title: 'Perfil' },
  console: { title: 'Console de comandos' }
};

let activeViewModal = null;

function openViewModal(view, { toggle = false } = {}) {
  const section = document.querySelector(`#viewDock .sidebar-view[data-view="${view}"]`);
  if (!section) return;
  if (activeViewModal?.view === view) {
    if (toggle) activeViewModal.close();
    return;
  }
  if (activeViewModal) activeViewModal.close();
  const meta = VIEW_MODAL_META[view] || { title: view };
  const handle = openModal({
    title: meta.title,
    wide: true,
    body: '',
    onMount: ({ body }) => {
      body.classList.add('view-modal-body');
      section.classList.remove('hidden');
      const header = section.querySelector('.sidebar-header');
      if (header) {
        const titleSpan = header.querySelector('span');
        if (titleSpan) titleSpan.classList.add('hidden');
        if (!header.querySelector('button')) header.classList.add('hidden');
        else header.classList.add('view-modal-actions');
      }
      body.appendChild(section);
      if (view === 'stats') renderStats();
      if (view === 'search') {
        renderSearchResults();
        window.setTimeout(() => $('globalSearchInput')?.focus(), 30);
      }
      if (view === 'outline') renderOutline();
      if (view === 'history') renderVersions();
      if (view === 'extensions') renderExtensions();
      if (view === 'settings') syncSettingsForm();
      if (view === 'profile') renderProfile();
      if (view === 'console') {
        renderTerminal();
        window.setTimeout(() => $('terminalInput')?.focus(), 30);
      }
    },
    onClose: () => {
      section.classList.add('hidden');
      const header = section.querySelector('.sidebar-header');
      if (header) {
        header.classList.remove('view-modal-actions');
        header.querySelector('span')?.classList.remove('hidden');
      }
      $('viewDock')?.appendChild(section);
      if (activeViewModal?.view === view) activeViewModal = null;
    }
  });
  handle.overlay.classList.add('view-modal-shell');
  activeViewModal = { view, close: handle.close };
}

function setView(view, { forceOpen = false } = {}) {
  if (view === 'chat') {
    openChat();
    return;
  }
  if (view === 'explorer' || view === 'themes') {
    const workbench = $('workbench');
    if (!workbench) return;
    if (window.innerWidth <= 980) {
      workbench.classList.add('mobile-sidebar');
      if (state.ui.chatOpen) {
        state.ui.chatOpen = false;
        workbench.classList.add('chat-closed');
      }
    } else {
      workbench.classList.remove('mobile-sidebar');
      state.ui.sidebarCollapsed = false;
      workbench.classList.remove('sidebar-collapsed');
      applyLayoutWidths();
    }
    updateLayoutButtons();
    if (view === 'themes') {
      window.setTimeout(() => {
        document.querySelector('.sidebar-header-theme')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }, 30);
    }
    persist();
    return;
  }
  openViewModal(view, { toggle: !forceOpen });
}

/* ------------------------------------------------------------------ */
/* Paleta de comandos e menus                                          */
/* ------------------------------------------------------------------ */

function commandList() {
  return [
    { id: 'new', label: 'Nova redação', hint: 'Ctrl+N', run: () => openNewEssayModal() },
    { id: 'verify', label: 'Verificar redação com o tutor', hint: 'Ctrl+Enter', run: runVerify },
    { id: 'lesson', label: 'Começar do zero (aula socrática)', hint: 'Tutor', run: runLesson },
    { id: 'chat', label: 'Abrir/fechar tutor', hint: 'Ctrl+Shift+I', run: toggleChat },
    { id: 'toggle-explorer', label: 'Alternar explorador', hint: 'Ctrl+B', run: toggleSidebar },
    { id: 'palette', label: 'Paleta de comandos', hint: 'Ctrl+Shift+P', run: openPalette },
    { id: 'quick-open', label: 'Abrir arquivo rapidamente', hint: 'Ctrl+P', run: openQuickOpen },
    { id: 'settings', label: 'Configurações', hint: 'Ctrl+,', run: () => setView('settings', { forceOpen: true }) },
    { id: 'profile', label: 'Perfil e conta', hint: '', run: () => setView('profile', { forceOpen: true }) },
    { id: 'explorer', label: 'Explorador de redações', hint: 'Ctrl+Shift+E', run: () => setView('explorer', { forceOpen: true }) },
    { id: 'themes', label: 'Temas ENEM', hint: '', run: () => setView('themes', { forceOpen: true }) },
    { id: 'stats', label: 'Estatísticas locais', hint: '', run: () => setView('stats', { forceOpen: true }) },
    { id: 'search', label: 'Pesquisar em todas as redações', hint: 'Ctrl+Shift+F', run: focusGlobalSearch },
    { id: 'outline', label: 'Estrutura da redação', hint: 'Ctrl+Shift+O', run: () => setView('outline', { forceOpen: true }) },
    { id: 'history', label: 'Histórico de versões', hint: '', run: () => setView('history', { forceOpen: true }) },
    { id: 'save-version', label: 'Salvar ponto de restauração', hint: 'Ctrl+S', run: () => saveVersionPoint('Salvo manualmente') },
    { id: 'extensions', label: 'Extensões e pacotes de repertório', hint: '', run: () => setView('extensions', { forceOpen: true }) },
    { id: 'dashboard', label: 'Painel de métricas do servidor', hint: '', run: openDashboard },
    { id: 'panel', label: 'Alternar painel inferior', hint: 'Ctrl+J', run: togglePanel },
    { id: 'terminal', label: 'Abrir console de comandos', hint: '', run: () => setView('console', { forceOpen: true }) },
    { id: 'problems', label: 'Abrir painel de problemas', hint: '', run: () => openPanel('problems') },
    { id: 'metrics', label: 'Abrir nota por competência', hint: '', run: () => openPanel('nota') },
    { id: 'split', label: 'Alternar visualização dividida', hint: 'Ctrl+\\', run: toggleSplit },
    { id: 'zen', label: 'Alternar modo foco', hint: 'Ctrl+K Z', run: toggleZen },
    { id: 'find', label: 'Localizar no texto', hint: 'Ctrl+F', run: () => openFindBar() },
    { id: 'replace', label: 'Localizar e substituir', hint: 'Ctrl+H', run: () => openFindBar({ replace: true }) },
    { id: 'minimap', label: 'Alternar minimapa', hint: '', run: toggleMinimap },
    { id: 'font-bigger', label: 'Aumentar fonte do editor', hint: '', run: () => changeFontSize(1) },
    { id: 'font-smaller', label: 'Diminuir fonte do editor', hint: '', run: () => changeFontSize(-1) },
    { id: 'export-txt', label: 'Exportar redação atual (.txt)', hint: '', run: exportTxt },
    { id: 'export-json', label: 'Exportar dados locais (.json)', hint: '', run: exportJson },
    { id: 'shortcuts', label: 'Atalhos de teclado', hint: '', run: showShortcuts },
    { id: 'about', label: 'Sobre o estúdio', hint: '', run: showAbout },
    { id: 'logout', label: 'Sair do perfil local', hint: '', run: logout }
  ];
}

function runCommand(id) {
  const command = commandList().find((item) => item.id === id);
  if (command) {
    addOutput(`Comando: ${command.label}`);
    command.run();
  }
}

function openPalette() {
  closeMenus();
  const commands = commandList();
  const { overlay, close } = openModal({
    title: 'Paleta de comandos',
    body: `<input id="paletteInput" class="palette-input" placeholder="Digite um comando…" autocomplete="off" spellcheck="false" />
      <div id="paletteList" class="palette-list"></div>`,
    onMount: ({ overlay, close }) => {
      const input = overlay.querySelector('#paletteInput');
      const list = overlay.querySelector('#paletteList');
      let filtered = commands;
      let active = 0;

      const render = () => {
        const query = input.value.toLowerCase().trim();
        filtered = commands.filter((command) => command.label.toLowerCase().includes(query));
        active = Math.min(active, Math.max(0, filtered.length - 1));
        list.innerHTML =
          filtered.length === 0
            ? '<div class="empty-state">Nenhum comando encontrado.</div>'
            : filtered
                .map(
                  (command, index) =>
                    `<button class="palette-item ${index === active ? 'active' : ''}" data-command="${escapeAttr(
                      command.id
                    )}">
                      <span>${escapeHtml(command.label)}</span>
                      <span class="palette-hint">${escapeHtml(command.hint || '')}</span>
                    </button>`
                )
                .join('');
      };

      const execute = (id) => {
        close();
        runCommand(id);
      };

      render();
      input.focus();
      input.addEventListener('input', render);
      input.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          active = Math.min(active + 1, filtered.length - 1);
          render();
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          active = Math.max(active - 1, 0);
          render();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          if (filtered[active]) execute(filtered[active].id);
        } else if (event.key === 'Escape') {
          close();
        }
      });
      list.addEventListener('click', (event) => {
        const button = event.target.closest('[data-command]');
        if (button) execute(button.dataset.command);
      });
    }
  });

  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });
}

function openMenu(button) {
  closeMenus();
  const menus = {
    file: [
      ['new', 'Nova redação', 'Ctrl+N'],
      ['quick-open', 'Abrir arquivo rapidamente', 'Ctrl+P'],
      [null],
      ['save-version', 'Salvar ponto de restauração', 'Ctrl+S'],
      ['verify', 'Verificar com tutor', 'Ctrl+Enter'],
      ['export-txt', 'Exportar redação (.txt)', ''],
      ['export-json', 'Exportar dados (.json)', ''],
      [null],
      ['profile', 'Perfil e conta', ''],
      ['logout', 'Sair', '']
    ],
    edit: [
      ['chat', 'Abrir/fechar tutor', 'Ctrl+Shift+I'],
      ['lesson', 'Começar do zero', ''],
      ['palette', 'Paleta de comandos', 'Ctrl+Shift+P'],
      ['find', 'Localizar', 'Ctrl+F'],
      ['replace', 'Localizar e substituir', 'Ctrl+H'],
      ['settings', 'Configurações', 'Ctrl+,']
    ],
    view: [
      ['explorer', 'Explorador', 'Ctrl+Shift+E'],
      ['search', 'Pesquisar em redações', 'Ctrl+Shift+F'],
      ['outline', 'Estrutura da redação', 'Ctrl+Shift+O'],
      ['history', 'Histórico de versões', ''],
      ['extensions', 'Extensões e repertórios', ''],
      ['themes', 'Temas ENEM', ''],
      ['stats', 'Estatísticas', ''],
      [null],
      ['terminal', 'Console', ''],
      ['problems', 'Painel de problemas', ''],
      ['metrics', 'Nota por competência', ''],
      ['panel', 'Alternar painel inferior', 'Ctrl+J'],
      ['split', 'Visualização dividida', 'Ctrl+\\'],
      ['zen', 'Modo foco', 'Ctrl+K Z'],
      ['minimap', 'Minimapa', ''],
      ['font-bigger', 'Aumentar fonte', ''],
      ['font-smaller', 'Diminuir fonte', '']
    ],
    help: [
      ['shortcuts', 'Atalhos de teclado', ''],
      ['about', 'Sobre', ''],
      ['dashboard', 'Painel de métricas', '']
    ]
  };

  const items = menus[button.dataset.menu] || [];
  const dropdown = $('menuDropdown');
  const commands = commandList();
  dropdown.innerHTML = items
    .map((item) => {
      if (!item[0]) return '<div class="menu-divider"></div>';
      const command = commands.find((c) => c.id === item[0]);
      return `<button class="menu-item" data-command="${escapeAttr(item[0])}">
          <span>${escapeHtml(item[1] || command?.label || item[0])}</span>
          <span class="menu-shortcut">${escapeHtml(item[2] || '')}</span>
        </button>`;
    })
    .join('');

  dropdown.classList.remove('hidden');
  button.classList.add('open');
  const rect = button.getBoundingClientRect();
  const width = 240;
  dropdown.style.left = `${Math.min(rect.left, window.innerWidth - width - 8)}px`;
  dropdown.style.top = `${rect.bottom + 2}px`;

  dropdown.querySelectorAll('[data-command]').forEach((item) => {
    item.addEventListener('click', () => {
      closeMenus();
      runCommand(item.dataset.command);
    });
  });
}

function closeMenus() {
  const dropdown = $('menuDropdown');
  if (dropdown) {
    dropdown.classList.add('hidden');
    dropdown.innerHTML = '';
  }
  document.querySelectorAll('.menu-btn.open').forEach((button) => button.classList.remove('open'));
  closeTutorMenu();
}

function closeTutorMenu() {
  $('tutorMenu')?.classList.add('hidden');
  const button = $('tutorMenuBtn');
  if (button) {
    button.classList.remove('active');
    button.setAttribute('aria-expanded', 'false');
  }
}

/* ------------------------------------------------------------------ */
/* Modais específicos                                                  */
/* ------------------------------------------------------------------ */

function themeOptionsHtml(selectedId = '') {
  return [
    '<option value="__free">Tema livre ENEM</option>',
    ...themes.map(
      (theme) =>
        `<option value="${escapeAttr(theme.id ?? '')}" data-title="${escapeAttr(theme.titulo)}" ${
          String(theme.id ?? '') === String(selectedId) ? 'selected' : ''
        }>${theme.ano_referencia ? `${theme.ano_referencia} · ` : ''}${escapeHtml(
          shortTheme(theme.titulo, 64)
        )}</option>`
    ),
    '<option value="__custom">Tema personalizado…</option>'
  ].join('');
}

function openNewEssayModal(preset = {}) {
  const current = activeEssay();
  const body = `<div class="modal-field">
      <label class="field-label" for="neTheme">Tema ENEM</label>
      <select id="neTheme" class="text-input">${themeOptionsHtml(preset.themeId ?? current?.themeId ?? '')}</select>
    </div>
    <div class="modal-field hidden" id="neCustomWrap">
      <label class="field-label" for="neCustom">Descreva o tema</label>
      <input id="neCustom" class="text-input" maxlength="180" placeholder="Ex.: Desafios da mobilidade urbana no Brasil" />
    </div>
    <div class="modal-field">
      <label class="field-label" for="neStage">Etapa</label>
      <select id="neStage" class="text-input">
        ${STAGES.map(
          (stage) =>
            `<option value="${stage.id}" ${stage.id === (preset.stage || current?.stage || 'completa') ? 'selected' : ''}>${escapeHtml(
              stage.label
            )} — ${escapeHtml(stage.hint)}</option>`
        ).join('')}
      </select>
    </div>
    <p class="hint">Cada redação vira um arquivo no explorador. Você pode manter vários temas e etapas abertos.</p>`;

  const { overlay, close } = openModal({
    title: 'Nova redação',
    body,
    footer: `<button class="btn btn-ghost" data-cancel>Cancelar</button>
      <button class="btn btn-primary" data-create>Criar arquivo</button>`,
    onMount: ({ overlay, close }) => {
      const themeSelect = overlay.querySelector('#neTheme');
      const customWrap = overlay.querySelector('#neCustomWrap');
      const customInput = overlay.querySelector('#neCustom');

      themeSelect.addEventListener('change', () => {
        const isCustom = themeSelect.value === '__custom';
        customWrap.classList.toggle('hidden', !isCustom);
        if (isCustom) customInput.focus();
      });

      overlay.querySelector('[data-cancel]').addEventListener('click', close);
      overlay.querySelector('[data-create]').addEventListener('click', () => {
        const stage = overlay.querySelector('#neStage').value;
        let theme = 'Tema livre ENEM';
        let themeId = null;

        if (themeSelect.value === '__custom') {
          theme = customInput.value.trim();
          if (!theme) {
            toast('Descreva o tema personalizado.', 'warning');
            customInput.focus();
            return;
          }
        } else if (themeSelect.value !== '__free') {
          const option = themeSelect.selectedOptions[0];
          theme = option?.dataset.title || option?.textContent || 'Tema livre ENEM';
          themeId = themeSelect.value ? Number(themeSelect.value) : null;
        }

        close();
        createNewEssay({ theme, themeId, stage });
      });
    }
  });

  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });
}

function applyTheme(theme) {
  const essay = activeEssay();
  if (!essay) {
    createNewEssay({ theme: theme.titulo, themeId: theme.id, stage: 'completa' });
    return;
  }
  const wasEmpty = !String(essay.text || '').trim();
  essay.theme = theme.titulo;
  essay.themeId = theme.id;
  essay.title = theme.titulo;
  if (wasEmpty) {
    essay.fileName = uniqueFileName(state.essays, `${slugify(theme.titulo)}.enem`, essay.id);
  }
  touchEssay(essay);
  renderAll();
  persist();
  toast(`Tema aplicado ao arquivo atual.`, 'success');
}

function applyCustomTheme(title) {
  const clean = String(title || '').trim();
  if (!clean) {
    toast('Digite um tema personalizado.', 'warning');
    return;
  }
  applyTheme({ id: null, titulo: clean });
  $('customThemeInput').value = '';
}

function editProfile() {
  const profile = state.profile;
  if (!profile) return;
  const body = `<div class="modal-field">
      <label class="field-label" for="profileName">Nome ou código</label>
      <input id="profileName" class="text-input" maxlength="60" value="${escapeAttr(profile.name)}" />
    </div>
    <div class="modal-field">
      <label class="field-label">Nível do tutor</label>
      <div class="level-grid">
        ${LEVELS.map(
          (level) =>
            `<label class="level-card">
              <input type="radio" name="profileLevel" value="${level.id}" ${
              profile.level === level.id ? 'checked' : ''
            } />
              <span class="level-title">${escapeHtml(level.label)}</span>
              <span class="level-desc">${escapeHtml(level.desc)}</span>
            </label>`
        ).join('')}
      </div>
    </div>`;

  const { overlay, close } = openModal({
    title: 'Editar perfil',
    body,
    footer: `<button class="btn btn-ghost" data-cancel>Cancelar</button>
      <button class="btn btn-primary" data-save>Salvar</button>`,
    onMount: ({ overlay, close }) => {
      overlay.querySelector('[data-cancel]').addEventListener('click', close);
      overlay.querySelector('[data-save]').addEventListener('click', () => {
        const name = overlay.querySelector('#profileName').value.trim();
        const level = overlay.querySelector('input[name="profileLevel"]:checked')?.value || profile.level;
        if (!name) {
          toast('Informe um nome.', 'warning');
          return;
        }
        state.profile = { ...profile, name, level };
        persist();
        close();
        renderProfile();
        renderAll();
        renderChat();
        syncSettingsForm();
        toast('Perfil atualizado.', 'success');
      });
    }
  });
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });
}

function showShortcuts() {
  openModal({
    title: 'Atalhos de teclado',
    body: `<table class="shortcut-table">
      <tbody>
        <tr><td>Nova redação</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">N</span></td></tr>
        <tr><td>Abrir arquivo rapidamente</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">P</span></td></tr>
        <tr><td>Salvar ponto de restauração</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">S</span></td></tr>
        <tr><td>Verificar com tutor</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">Enter</span></td></tr>
        <tr><td>Abrir/fechar tutor</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">Shift</span> + <span class="shortcut-key">I</span></td></tr>
        <tr><td>Paleta de comandos</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">Shift</span> + <span class="shortcut-key">P</span></td></tr>
        <tr><td>Pesquisar em redações</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">Shift</span> + <span class="shortcut-key">F</span></td></tr>
        <tr><td>Estrutura da redação</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">Shift</span> + <span class="shortcut-key">O</span></td></tr>
        <tr><td>Explorador</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">Shift</span> + <span class="shortcut-key">E</span></td></tr>
        <tr><td>Localizar / substituir</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">F</span> / <span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">H</span></td></tr>
        <tr><td>Visualização dividida</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">\</span></td></tr>
        <tr><td>Modo foco</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">K</span>, <span class="shortcut-key">Z</span></td></tr>
        <tr><td>Painel inferior</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">J</span></td></tr>
        <tr><td>Barra lateral</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">B</span></td></tr>
        <tr><td>Configurações</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">,</span></td></tr>
        <tr><td>Enviar mensagem</td><td><span class="shortcut-key">Enter</span></td></tr>
        <tr><td>Quebrar linha no chat</td><td><span class="shortcut-key">Shift</span> + <span class="shortcut-key">Enter</span></td></tr>
      </tbody>
    </table>`
  });
}

function showAbout() {
  openModal({
    title: 'Sobre o Estúdio de Redação',
    body: `<p><strong>Tutor Socrático ENEM</strong> — um ambiente de escrita inspirado no VS Code, com um copiloto que guia sem escrever por você.</p>
      <ul>
        <li>Dicas locais instantâneas, sem custo de IA.</li>
        <li>Verificação por competência com linha e trecho.</li>
        <li>Temas oficiais 2023–2025 e temas personalizados.</li>
        <li>Modos: completa, introdução, desenvolvimento e conclusão.</li>
        <li>Perfil e configurações salvos neste dispositivo.</li>
      </ul>
      <p class="hint">A nota exibida é uma estimativa formativa, não uma correção oficial do INEP. O tutor nunca escreve parágrafos prontos.</p>`
  });
}

async function logout() {
  confirmDialog({
    title: 'Sair da conta',
    message: 'Encerrar sua sessão neste navegador? Suas redações locais continuam salvas aqui.',
    confirmLabel: 'Sair',
    danger: true,
    onConfirm: async () => {
      try {
        await api.logout();
      } catch (error) {
        console.warn('Não foi possível encerrar a sessão no servidor:', error.message);
      }
      state.profile = null;
      persist();
      window.location.reload();
    }
  });
}

function exportTxt() {
  const essay = activeEssay();
  if (!essay) {
    toast('Abra uma redação para exportar.', 'warning');
    return;
  }
  const content = `${essay.theme}\n${stageLabel(essay.stage)}\n\n${essay.text}\n`;
  downloadFile(essay.fileName.replace(/\.enem$/i, '.txt'), content);
  toast('Redação exportada em .txt.', 'success');
}

function exportJson() {
  downloadFile(
    `tutor-enem-dados-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify(state, null, 2),
    'application/json;charset=utf-8'
  );
  toast('Dados locais exportados.', 'success');
}

function changeFontSize(delta) {
  const size = Math.max(13, Math.min(22, Number(state.settings.fontSize) + delta));
  state.settings.fontSize = size;
  const range = $('settingFontSize');
  if (range) range.value = size;
  $('settingFontSizeValue').textContent = `${size}px`;
  applySettings();
  persist();
}

function toggleMinimap() {
  state.settings.minimap = !state.settings.minimap;
  const checkbox = $('settingMinimap');
  if (checkbox) checkbox.checked = state.settings.minimap;
  applySettings();
  updateEditorVisibility();
  persist();
  toast(state.settings.minimap ? 'Minimapa ativado.' : 'Minimapa oculto.', 'info');
}

/* ------------------------------------------------------------------ */
/* Conhecimento, extensões e repertórios                               */
/* ------------------------------------------------------------------ */

async function refreshKnowledge() {
  const [connRes, repRes, matrizRes] = await Promise.allSettled([
    api.connectives(),
    api.repertorios(),
    api.matriz()
  ]);
  let loaded = 0;
  if (connRes.status === 'fulfilled' && connRes.value) {
    knowledge.connectives = connRes.value;
    connectivesCache = connRes.value;
    loaded += 1;
  }
  if (repRes.status === 'fulfilled' && repRes.value) {
    knowledge.repertorios = repRes.value;
    loaded += 1;
  }
  if (matrizRes.status === 'fulfilled' && matrizRes.value) {
    knowledge.matriz = matrizRes.value;
    loaded += 1;
  }
  knowledge.installedPacks = Array.isArray(state.settings.extensions) ? state.settings.extensions : [];
  setMonacoKnowledge({
    connectives: knowledge.connectives,
    repertorios: knowledge.repertorios,
    installedPacks: knowledge.installedPacks
  });
  if (loaded > 0) {
    addOutput(
      `Base pedagógica carregada: conectivos, ${knowledge.repertorios?.eixos?.length || 0} eixos de repertório e matriz ENEM.`,
      'success'
    );
  } else {
    addOutput('Não foi possível carregar conectivos/repertórios do servidor; usando fallback local.', 'warn');
  }
  renderExtensions();
  renderOutline();
}

function renderExtensions() {
  const el = $('extensionList');
  if (!el) return;
  const eixos = knowledge.repertorios?.eixos || [];
  if (eixos.length === 0) {
    el.innerHTML =
      '<div class="empty-state" style="padding:12px;text-align:left">Carregando pacotes de repertório do servidor…</div>';
    return;
  }
  const installed = new Set(state.settings.extensions || []);
  el.innerHTML = eixos
    .map((eixo) => {
      const on = installed.has(eixo.eixo);
      const items = (eixo.repertorios || [])
        .map(
          (item) => `<div class="extension-ref">
              <strong>${escapeHtml(item.fonte)}</strong>
              <span>${escapeHtml(item.ideia_central || '')}</span>
              ${on && item.como_tornar_produtivo ? `<em>Como usar: ${escapeHtml(item.como_tornar_produtivo)}</em>` : ''}
            </div>`
        )
        .join('');
      return `<div class="extension-card ${on ? 'installed' : ''}">
          <div class="extension-head">
            <div>
              <div class="extension-name">${escapeHtml(eixo.eixo)}</div>
              <div class="extension-sub">${(eixo.repertorios || []).length} repertório(s) · ${on ? 'instalado' : 'disponível'}</div>
            </div>
            <button class="btn-mini ${on ? '' : 'primary'}" data-pack-toggle="${escapeAttr(eixo.eixo)}" type="button">
              ${on ? 'Desinstalar' : 'Instalar'}
            </button>
          </div>
          <div class="extension-refs">${items}</div>
          <p class="extension-tip">${
            on
              ? 'As fontes deste pacote aparecem no autocomplete do editor e nas sugestões do tutor.'
              : 'Instale para receber as fontes no autocomplete do editor.'
          }</p>
        </div>`;
    })
    .join('');
}

function toggleExtension(name) {
  const set = new Set(state.settings.extensions || []);
  if (set.has(name)) set.delete(name);
  else set.add(name);
  state.settings.extensions = Array.from(set);
  knowledge.installedPacks = state.settings.extensions.slice();
  setMonacoKnowledge({
    connectives: knowledge.connectives,
    repertorios: knowledge.repertorios,
    installedPacks: knowledge.installedPacks
  });
  persist();
  renderExtensions();
  const active = set.has(name);
  addOutput(`Pacote de repertório ${active ? 'instalado' : 'removido'}: ${name}.`, active ? 'success' : 'info');
  toast(active ? `Pacote “${name}” instalado no editor.` : `Pacote “${name}” desinstalado.`, 'success', 3200);
}

/* ------------------------------------------------------------------ */
/* Histórico de versões (source control da redação)                    */
/* ------------------------------------------------------------------ */

function saveVersionPoint(label = 'Ponto de restauração') {
  const essay = activeEssay();
  if (!essay) {
    toast('Abra uma redação para salvar uma versão.', 'warning');
    return null;
  }
  const version = snapshotEssay(essay, { label });
  touchEssay(essay);
  persist();
  renderVersions();
  renderStatus();
  if (version) {
    addOutput(`Versão salva: “${version.label}” (${version.words} palavras).`, 'success');
    toast('Ponto de restauração criado no histórico.', 'success', 2600);
  } else {
    addOutput('Nenhuma alteração desde a última versão salva.', 'info');
    toast('Sem alterações desde a última versão.', 'info', 2200);
  }
  return version;
}

function confirmRestoreVersion(versionId) {
  const essay = activeEssay();
  const version = findVersion(essay, versionId);
  if (!essay || !version) return;
  confirmDialog({
    title: 'Restaurar versão',
    message: `Restaurar “${version.label}” (${formatDate(version.at)})? O texto atual será guardado no histórico antes de ser substituído.`,
    confirmLabel: 'Restaurar versão',
    onConfirm: () => {
      const restored = restoreEssayVersion(essay, versionId);
      if (!restored) return;
      resetCoachState();
      syncEditor();
      renderAll();
      persist();
      addOutput(`Versão restaurada: “${version.label}”.`, 'success');
      toast('Versão restaurada. O texto anterior ficou salvo no histórico.', 'success', 3400);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Split view (comparação lado a lado)                                 */
/* ------------------------------------------------------------------ */

function disposeSplitDiff() {
  if (splitDiffEditor) {
    try {
      splitDiffEditor.dispose();
    } catch {
      /* ignore */
    }
    splitDiffEditor = null;
  }
}

function ensureSplitSelect() {
  const select = $('secondarySelect');
  if (!select) return;
  const essay = activeEssay();
  if (!essay) {
    select.innerHTML = '';
    return;
  }
  const versions = ensureVersions(essay);
  const options = ['<option value="base">Texto ao abrir a comparação</option>'];
  versions.forEach((version, index) => {
    options.push(
      `<option value="${escapeAttr(version.id)}">v${versions.length - index} · ${escapeHtml(
        version.label
      )} · ${escapeHtml(versionTime(version))}</option>`
    );
  });
  select.innerHTML = options.join('');
  const exists = Array.from(select.options).some((option) => option.value === splitTarget);
  if (!exists) splitTarget = 'base';
  select.value = splitTarget;
}

function splitOldText(essay) {
  if (!essay) return '';
  if (splitTarget === 'base') return splitBaseText;
  const version = findVersion(essay, splitTarget);
  return version ? version.text : splitBaseText;
}

function renderUnifiedDiffHtml(container, oldText, newText) {
  const changes = diffLines(String(oldText || ''), String(newText || ''));
  const stats = diffStats(changes);
  if (stats.changed === 0) {
    container.innerHTML = `<div class="diff-empty">Nenhuma diferença entre as versões comparadas.</div>`;
    return;
  }
  const rows = changes
    .map((change) => {
      const sign = change.type === 'add' ? '+' : change.type === 'del' ? '−' : ' ';
      const text = change.text === '' ? '&nbsp;' : escapeHtml(change.text);
      return `<div class="diff-line ${change.type}">
          <span class="diff-sign">${sign}</span>
          <span class="diff-num">${change.oldLine ?? ''}</span>
          <span class="diff-num">${change.newLine ?? ''}</span>
          <span class="diff-text">${text}</span>
        </div>`;
    })
    .join('');
  container.innerHTML = `<div class="diff-toolbar">
      <span class="diff-added">+${stats.added} adicionada(s)</span>
      <span class="diff-removed">−${stats.removed} removida(s)</span>
      <span class="muted">${escapeHtml(
        splitTarget === 'base' ? 'Texto ao abrir' : findVersion(activeEssay(), splitTarget)?.label || 'Versão'
      )} → texto atual</span>
    </div>
    <div class="diff-lines">${rows}</div>`;
}

function renderSplit() {
  const split = $('editorSplit');
  const pane = $('secondaryPane');
  if (!split || !pane) return;
  split.classList.toggle('split-active', splitOpen);
  pane.classList.toggle('hidden', !splitOpen);
  const toggleBtn = $('toggleSplitBtn');
  if (toggleBtn) {
    toggleBtn.classList.toggle('active', splitOpen);
    toggleBtn.setAttribute('aria-pressed', String(splitOpen));
  }
  if (!splitOpen) {
    disposeSplitDiff();
    return;
  }
  const essay = activeEssay();
  if (!essay) {
    setSplitOpen(false, { silent: true });
    return;
  }
  ensureSplitSelect();
  const oldText = splitOldText(essay);
  const newText = essay.text || '';
  const title = $('secondaryTitle');
  if (title) {
    const stats = diffStats(diffLines(oldText, newText));
    title.textContent = `Comparar · +${stats.added} / −${stats.removed}`;
  }
  const body = $('secondaryBody');
  if (!body) return;
  const token = ++splitRenderToken;
  disposeSplitDiff();

  const renderFallback = () => {
    if (token !== splitRenderToken) return;
    renderUnifiedDiffHtml(body, oldText, newText);
  };

  if (editor?.engine === 'monaco') {
    body.innerHTML = '<div class="split-loading">Calculando diferenças…</div>';
    loadMonaco()
      .then((monaco) => {
        if (token !== splitRenderToken || !splitOpen) return;
        body.innerHTML = '<div class="split-monaco-host" id="splitMonacoHost"></div>';
        try {
          splitDiffEditor = createMonacoDiffEditor({
            monaco,
            host: $('splitMonacoHost'),
            original: oldText,
            modified: newText,
            fontSize: Math.max(12, Number(state.settings.fontSize) - 1),
            renderSideBySide: false
          });
        } catch {
          renderFallback();
        }
      })
      .catch(renderFallback);
  } else {
    renderFallback();
  }
  window.setTimeout(() => splitDiffEditor?.layout?.(), 60);
}

function setSplitOpen(open, { silent = false } = {}) {
  if (open && !activeEssay()) {
    if (!silent) toast('Abra uma redação para comparar versões.', 'warning');
    splitOpen = false;
    renderSplit();
    return;
  }
  splitOpen = Boolean(open);
  renderSplit();
  window.setTimeout(() => editor?.layout?.(), 60);
  if (!silent) {
    addOutput(splitOpen ? 'Visualização dividida aberta.' : 'Visualização dividida fechada.', 'info');
  }
}

function toggleSplit() {
  if (splitOpen) {
    setSplitOpen(false);
    return;
  }
  const essay = activeEssay();
  splitBaseText = essay?.text || '';
  splitTarget = 'base';
  setSplitOpen(true);
}

function openSplitCompare(versionId) {
  const essay = activeEssay();
  splitBaseText = essay?.text || '';
  splitTarget = versionId || 'base';
  setSplitOpen(true);
}

function restoreSplitIfNeeded() {
  const split = $('editorSplit');
  const pane = $('secondaryPane');
  if (splitOpen) {
    renderSplit();
  } else {
    split?.classList.remove('split-active');
    pane?.classList.add('hidden');
    disposeSplitDiff();
  }
}

/* ------------------------------------------------------------------ */
/* Modo foco (zen)                                                     */
/* ------------------------------------------------------------------ */

function setZenMode(enabled) {
  zenMode = Boolean(enabled);
  $('appShell')?.classList.toggle('zen-mode', zenMode);
  $('zenExitBtn')?.classList.toggle('hidden', !zenMode);
  const button = $('toggleZenBtn');
  if (button) {
    button.classList.toggle('active', zenMode);
    button.setAttribute('aria-pressed', String(zenMode));
  }
  window.requestAnimationFrame(() => {
    editor?.layout?.();
    if (zenMode) editor?.focus?.();
  });
  if (zenMode) addOutput('Modo foco ativado. Pressione Esc para sair.', 'info');
}

function toggleZen() {
  setZenMode(!zenMode);
}

/* ------------------------------------------------------------------ */
/* Console / terminal adaptado                                         */
/* ------------------------------------------------------------------ */

function renderTerminal() {
  const log = $('terminalLog');
  if (!log) return;
  if (terminalLog.length === 0) {
    log.innerHTML =
      '<div class="terminal-line muted">Console do Estúdio de Redação. Digite <code>ajuda</code> para ver os comandos.</div>';
    return;
  }
  log.innerHTML = terminalLog
    .map(
      (entry) =>
        `<div class="terminal-line ${escapeAttr(entry.kind || 'info')}">${
          entry.kind === 'prompt' ? '' : ''
        }${escapeHtml(entry.text)}</div>`
    )
    .join('');
  log.scrollTop = log.scrollHeight;
}

function appendTerminal(lines = []) {
  for (const entry of lines) {
    terminalLog.push({
      text: String(entry?.text ?? entry),
      kind: entry?.kind || 'info'
    });
  }
  if (terminalLog.length > 240) terminalLog = terminalLog.slice(-240);
  renderTerminal();
}

function executeTerminal(raw) {
  const input = String(raw || '').trim();
  if (!input) return;
  terminalHistory.push(input);
  if (terminalHistory.length > 80) terminalHistory = terminalHistory.slice(-80);
  terminalHistoryIndex = terminalHistory.length;
  appendTerminal([{ text: `redacao › ${input}`, kind: 'prompt' }]);
  const essay = activeEssay();
  const result = runTerminalCommand(input, {
    essay,
    structure: essay ? currentStructure || analyzeStructure(essay.text, essay.stage) : null,
    problems: currentProblems,
    connectives: knowledge.connectives,
    repertorios: knowledge.repertorios,
    matriz: knowledge.matriz,
    installedPacks: state.settings.extensions || [],
    versions: essay ? ensureVersions(essay) : []
  });
  if (Array.isArray(result.output) && result.output.length > 0) appendTerminal(result.output);
  const action = result.action;
  if (!action) return;
  switch (action.type) {
    case 'clear':
      terminalLog = [];
      renderTerminal();
      break;
    case 'chat':
      openChat();
      sendChatMessage(action.question, { display: action.question });
      break;
    case 'history':
      setView('history', { forceOpen: true });
      break;
    case 'extensions':
      setView('extensions', { forceOpen: true });
      break;
    case 'saveVersion':
      saveVersionPoint('Salvo pelo console');
      break;
    case 'verify':
      runVerify();
      break;
    case 'search':
      setView('search', { forceOpen: true });
      if ($('globalSearchInput')) {
        $('globalSearchInput').value = action.query || '';
        renderSearchResults();
        $('globalSearchInput').focus();
      }
      break;
    case 'split':
      toggleSplit();
      break;
    case 'zen':
      toggleZen();
      break;
    case 'about':
      showAbout();
      break;
    default:
      break;
  }
}

/* ------------------------------------------------------------------ */
/* Tutor ao vivo (local + IA) e ações rápidas                          */
/* ------------------------------------------------------------------ */

function activeCoachData() {
  const essay = activeEssay();
  if (!essay) return null;
  if (currentAiCoach && currentCoach && currentAiCoachKey === currentCoach.key) {
    return { ...currentAiCoach, source: 'ia' };
  }
  return currentCoach ? { ...currentCoach, source: 'local' } : null;
}

function renderTutorLive() {
  const box = $('tutorLive');
  if (!box) return;
  const essay = activeEssay();
  if (!essay || (!state.settings.liveCoach && !state.settings.liveAi)) {
    box.classList.add('hidden');
    return;
  }
  const coach = activeCoachData();
  if (!coach) {
    box.classList.add('hidden');
    return;
  }
  if (dismissedCoachKey && currentCoach && dismissedCoachKey === currentCoach.key) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  box.dataset.line = coach.line ? String(coach.line) : '';
  box.dataset.focus = coach.focus || 'GERAL';
  const title = $('tutorLiveTitle');
  const focus = $('tutorLiveFocus');
  const headline = $('tutorLiveHeadline');
  const message = $('tutorLiveMessage');
  const question = $('tutorLiveQuestion');
  const goBtn = $('tutorLiveGoBtn');
  if (title) title.textContent = 'Tutor ao vivo';
  if (focus) {
    focus.textContent = `${coach.focus || 'GERAL'}${coach.line ? ` · Ln ${coach.line}` : ''}`;
  }
  if (headline) headline.textContent = coach.headline || 'Vamos revisar este trecho';
  if (message) {
    const baseMessage = coach.message || '';
    const quoteText = String(coach.trecho || '').trim();
    const hasQuote =
      !quoteText || baseMessage.toLowerCase().includes(quoteText.toLowerCase());
    message.textContent = hasQuote
      ? baseMessage
      : `No trecho “${quoteText}”: ${baseMessage}`;
  }
  if (question) {
    const questions = Array.isArray(coach.questions) ? coach.questions.slice(0, 2) : [];
    const extra = [];
    if (coach.hint) extra.push(`<div class="tutor-live-hint"><strong>Pista:</strong> ${escapeHtml(coach.hint)}</div>`);
    if (coach.task) extra.push(`<div class="tutor-live-task"><strong>Microtarefa:</strong> ${escapeHtml(coach.task)}</div>`);
    question.innerHTML =
      questions.map((item) => `<div class="tutor-live-q">${escapeHtml(item)}</div>`).join('') + extra.join('');
  }
  if (goBtn) goBtn.disabled = !coach.line;
}

function askCoachInChat() {
  const essay = activeEssay();
  if (!essay) return;
  const coach = activeCoachData();
  if (!coach) {
    toast('O tutor ainda não tem uma intervenção para este texto.', 'info');
    return;
  }
  const question = coach.questions?.[0] || coach.message || 'O que posso melhorar agora?';
  const meta = `${coach.focus || 'GERAL'}${coach.line ? ` · Ln ${coach.line}` : ''}`;
  const prompt = `Sobre "${coach.headline || 'meu texto'}" (${meta}): ${question}`;
  openChat();
  sendChatMessage(prompt, { display: question });
}

function scheduleCoachAi() {
  if (!state.settings.liveAi) return;
  const essay = activeEssay();
  if (!essay || !currentCoach) return;
  if (String(essay.text || '').trim().length < 100) return;
  if (busy.chat || busy.verify || coachAiBusy) return;
  window.clearTimeout(coachAiTimer);
  const hasSevere = currentProblems.some((problem) => problem.severity === 'error' || problem.severity === 'warning');
  coachAiTimer = window.setTimeout(runCoachAi, hasSevere ? 1800 : 3600);
}

async function runCoachAi() {
  const essay = activeEssay();
  if (!essay || !state.settings.liveAi || !currentCoach) return;
  if (busy.chat || busy.verify || coachAiBusy) return;
  if (online === false) return;
  if (Date.now() - lastCoachAiAt < 18000) return;
  if (lastCoachAiFingerprint === essay.text) return;

  coachAiBusy = true;
  lastCoachAiAt = Date.now();
  try {
    const result = await api.coach({
      tema: essay.theme,
      etapa: essay.stage,
      essayText: essay.text,
      nivelAluno: state.profile?.level || 'intermediario',
      nivelAjuda: Math.max(2, Number(state.settings.helpLevel) || 1),
      provider: state.settings.provider || undefined,
      model: state.settings.model || undefined,
      currentLine: editor?.getCurrentLineText?.() || '',
      selection: editor?.getSelectionText?.() || '',
      diagnostics: currentProblems.slice(0, 5).map((problem) => ({
        competencia: problem.competencia,
        code: problem.code,
        severity: problem.severity,
        line: problem.line,
        message: problem.message
      })),
      localCoach: {
        headline: currentCoach.headline,
        message: currentCoach.message,
        focus: currentCoach.focus,
        code: currentCoach.code,
        line: currentCoach.line,
        trecho: currentCoach.trecho,
        questions: currentCoach.questions
      }
    });
    if (!result?.coach) throw new Error('O coach não retornou uma intervenção.');
    currentAiCoach = result.coach;
    currentAiCoachKey = currentCoach?.key || '';
    lastCoachAiFingerprint = essay.text;
    coachAiFailures = 0;
    addOutput(
      `Coach ao vivo respondeu em ${Math.round(result.latencyMs || 0)} ms (${result.provider || 'IA'}${
        result.model ? `/${result.model}` : ''
      }).`,
      'success'
    );
    renderTutorLive();
  } catch (error) {
    coachAiFailures += 1;
    addOutput(`Coach ao vivo indisponível: ${error.message}`, 'warn');
    if (coachAiFailures >= 2) {
      state.settings.liveAi = false;
      syncSettingsForm();
      persist();
      toast(
        'Desliguei o coach com IA após falhas consecutivas para preservar sua cota. O tutor local continua ativo.',
        'warning',
        6000
      );
    }
  } finally {
    coachAiBusy = false;
  }
}

function scheduleProactiveNudge() {
  window.clearTimeout(proactiveTimer);
  $('coachNudge')?.classList.add('hidden');
  if (!state.settings.tutorProactive) return;
  proactiveTimer = window.setTimeout(showProactiveNudge, 14000);
}

function showProactiveNudge() {
  const essay = activeEssay();
  if (!essay || !state.settings.tutorProactive) return;
  if (document.querySelector('.modal-overlay')) return;
  const words = countWords(essay.text || '');
  if (words < 30) return;
  const coach = activeCoachData();
  if (!coach) return;
  const key = `${coach.key || coach.focus}:${essay.text.length}:${coach.headline}`;
  if (lastProactiveKey === key) return;
  const nudge = $('coachNudge');
  if (!nudge) return;
  lastProactiveKey = key;
  const prompt = coach.questions?.[0] || coach.message;
  nudge.innerHTML = `<span class="coach-nudge-icon">${icons.lightbulb}</span>
    <div class="coach-nudge-body">
      <strong>${escapeHtml(coach.headline || 'Tutor ao vivo')}</strong>
      <span>${escapeHtml(prompt)}</span>
    </div>
    <div class="coach-nudge-actions">
      <button class="ghost-btn" data-nudge="ask" type="button">Perguntar</button>
      <button class="ghost-btn" data-nudge="dismiss" type="button">Dispensar</button>
    </div>`;
  nudge.classList.remove('hidden');
  window.clearTimeout(nudgeHideTimer);
  nudgeHideTimer = window.setTimeout(() => nudge.classList.add('hidden'), 22000);
}

function pushLocalAssistantMessage(essay, userLabel, content) {
  const now = new Date().toISOString();
  if (userLabel) {
    pushChat(state, essay.id, {
      id: uid('msg'),
      role: 'user',
      content: userLabel,
      at: now
    });
  }
  pushChat(state, essay.id, {
    id: uid('msg'),
    role: 'assistant',
    content,
    at: new Date().toISOString(),
    kind: 'coach',
    provider: 'local',
    model: 'tutor local'
  });
}

function quickReplyContent(kind, essay) {
  const level = state.profile?.level || 'intermediario';
  const helpLevel = Math.max(2, Number(state.settings.helpLevel) || 1);
  const problems = currentProblems || [];
  const structure = currentStructure || analyzeStructure(essay.text || '', essay.stage);
  const topProblem = pickFocusProblem(problems, level);

  if (kind === 'hint') {
    const coach = topProblem
      ? coachForProblem(topProblem, { level, helpLevel })
      : currentCoach
        ? { ...currentCoach, hint: currentCoach.hint || currentCoach.message }
        : null;
    if (!coach) return '**Pista:** continue desenvolvendo o parágrafo atual com uma causa e uma consequência.';
    const parts = [];
    if (coach.headline) parts.push(`**${coach.headline}**`);
    if (coach.message) parts.push(coach.message);
    if (coach.hint) parts.push(`**Pista:** ${coach.hint}`);
    if (coach.task) parts.push(`**Microtarefa:** ${coach.task}`);
    const question = coach.questions?.[0];
    if (question) parts.push(`**Pergunta:** ${question}`);
    return parts.join('\n\n');
  }

  if (kind === 'paragraph') {
    const paragraphs = structure.paragraphs || [];
    if (paragraphs.length === 0) {
      return 'Ainda não há parágrafos para revisar. Comece pela introdução: repertório + contextualização + tese.';
    }
    const cursorLine = lastCursor?.line || 1;
    const paragraph =
      paragraphs.find((item) => cursorLine >= item.startLine && cursorLine <= item.endLine) ||
      paragraphs[paragraphs.length - 1];
    const paragraphProblems = problems.filter(
      (problem) => problem.line && problem.line >= paragraph.startLine && problem.line <= paragraph.endLine
    );
    const parts = [
      `**${paragraph.roleLabel} (Ln ${paragraph.startLine}–${paragraph.endLine})** — ${paragraph.words} palavras, ~${paragraph.estimatedLines} linhas.`,
      paragraph.preview ? `Primeira frase: “${paragraph.preview}”` : ''
    ];
    if (paragraph.role === 'introducao') {
      parts.push(
        paragraph.hasThesis
          ? 'A introdução já sinaliza uma tese. Verifique se ela tem dois eixos claros.'
          : 'A introdução ainda não fecha uma tese explícita com posição + dois eixos.'
      );
    }
    if (paragraph.hasRepertoire) parts.push('Há repertório sociocultural neste parágrafo: explique o que ele revela sobre o problema.');
    const strongest = pickFocusProblem(paragraphProblems, level) || paragraphProblems[0];
    if (strongest) {
      const coach = coachForProblem(strongest, { level, helpLevel });
      if (coach) {
        parts.push(`**Ponto prioritário:** ${coach.headline}`);
        if (coach.message) parts.push(coach.message);
        if (coach.hint) parts.push(`**Pista:** ${coach.hint}`);
        if (coach.task) parts.push(`**Microtarefa:** ${coach.task}`);
        const question = coach.questions?.[0];
        if (question) parts.push(`**Pergunta:** ${question}`);
      }
    } else {
      parts.push(
        'O parágrafo está bom: não encontrei problemas graves neste bloco. O próximo passo é aprofundar a análise com causa e consequência.'
      );
      parts.push('**Pergunta:** qual é a causa mais profunda do que você afirmou neste parágrafo?');
    }
    return parts.filter(Boolean).join('\n\n');
  }

  if (kind === 'thesis') {
    const intro =
      (structure.paragraphs || []).find((item) => item.role === 'introducao') ||
      (structure.paragraphs || [])[0] ||
      null;
    if (!intro || !String(intro.text || '').trim()) {
      return '**Ainda não há introdução para testar.**\n\n**Pergunta:** em uma frase, qual é a sua posição sobre o tema?\n\n**Microtarefa:** escreva uma tese com posição + dois eixos.';
    }
    if (intro.hasThesis) {
      return [
        '**Sua introdução já sinaliza uma tese.**',
        'Agora teste se ela tem dois eixos que aparecem de verdade nos desenvolvimentos: se não aparecerem, a tese fica solta.',
        `**Pergunta:** quais são os dois eixos que você anunciou e em qual parágrafo cada um é defendido?`,
        '**Microtarefa:** escreva ao lado de cada desenvolvimento o eixo da tese que ele defende.'
      ].join('\n\n');
    }
    return [
      '**Sua introdução ainda não fecha uma tese.**',
      'O leitor termina o parágrafo sem saber qual é a sua posição e quais dois caminhos serão defendidos.',
      '**Pergunta:** qual é a sua posição em uma frase e quais dois aspectos do problema você vai defender?',
      '**Microtarefa:** reescreva apenas a última frase da introdução como uma tese com dois eixos.'
    ].join('\n\n');
  }

  // kind === 'error'
  if (topProblem) {
    const coach = coachForProblem(topProblem, { level, helpLevel });
    if (coach) {
      return [
        `**Erro prioritário · ${topProblem.competencia || 'GERAL'}${
          topProblem.line ? ` · Ln ${topProblem.line}` : ''
        }**`,
        topProblem.message,
        coachToText(coach)
      ]
        .filter(Boolean)
        .join('\n\n');
    }
  }
  if (currentCoach) {
    return coachToText(currentCoach);
  }
  return '**Nenhum erro evidente agora.** Continue escrevendo e verifique com o tutor ao final para ver a nota estimada.';
}

function handleQuickAction(kind) {
  const essay = ensureEssay();
  const labels = {
    error: 'Quero entender meu erro principal.',
    hint: 'Me dê só uma pista, sem escrever por mim.',
    paragraph: 'Revise o parágrafo onde estou.',
    thesis: 'Teste minha tese.'
  };
  const content = quickReplyContent(kind, essay);
  openChat();
  pushLocalAssistantMessage(essay, labels[kind] || 'Ação rápida do tutor', content);
  renderChat();
  persist();
  addOutput(`Ação rápida do tutor local: ${kind}.`, 'info');
}

function handleMonacoTutorHelp(payload = {}) {
  const essay = activeEssay();
  if (!essay) return;
  const line = Number(payload.line) || lastCursor?.line || 1;
  const level = state.profile?.level || 'intermediario';
  const helpLevel = Math.max(2, Number(state.settings.helpLevel) || 1);
  const problem =
    currentProblems.find(
      (item) => item.line === line && (!payload.code || item.code === payload.code)
    ) ||
    currentProblems.find((item) => item.line === line) ||
    currentProblems.find((item) => payload.code && item.code === payload.code) ||
    pickFocusProblem(currentProblems, level);
  const coach = problem
    ? coachForProblem(problem, { level, helpLevel })
    : currentCoach;
  const content = coach
    ? `${problem ? `**Ln ${line} · ${problem.competencia || 'GERAL'}**\n${problem.message}\n\n` : ''}${coachToText(
        coach
      )}`
    : '**Tudo certo nesta linha.** Continue desenvolvendo a ideia com uma causa e uma consequência.';
  pushLocalAssistantMessage(essay, `Tutor, me ajude com a linha ${line}.`, content);
  openChat();
  renderChat();
  persist();
  addOutput(`Ajuda do tutor solicitada para a linha ${line}.`, 'info');
  focusLine(line);
}

function handleNudgeClick(event) {
  const button = event.target.closest('[data-nudge]');
  if (!button) return;
  const nudge = $('coachNudge');
  const action = button.dataset.nudge;
  if (action === 'ask') {
    const coach = activeCoachData();
    const question = coach?.questions?.[0] || coach?.message || 'O que posso melhorar agora?';
    nudge?.classList.add('hidden');
    openChat();
    const input = $('chatInput');
    if (input) {
      input.value = coach?.headline ? `Sobre "${coach.headline}": ${question}` : question;
      input.focus();
      input.dispatchEvent(new Event('input'));
    }
  } else if (action === 'dismiss') {
    nudge?.classList.add('hidden');
    if (currentCoach) dismissedCoachKey = currentCoach.key;
    renderTutorLive();
  }
}

/* ------------------------------------------------------------------ */
/* Busca local no editor (find bar) e quick open                       */
/* ------------------------------------------------------------------ */

function openFindBar({ replace = false } = {}) {
  if (editor?.engine === 'monaco') {
    if (replace) editor.openReplace?.();
    else editor.openFind?.();
    return;
  }
  const bar = $('findBar');
  if (!bar) return;
  bar.classList.remove('hidden');
  const input = $('findInput');
  const selection = editor?.getSelectionText?.() || '';
  if (selection && !selection.includes('\n') && input) input.value = selection;
  if (replace) {
    $('findReplaceInput')?.focus();
  } else {
    input?.focus();
    input?.select?.();
  }
}

function closeFindBar() {
  $('findBar')?.classList.add('hidden');
  editor?.focus?.();
}

function runFind(backward = false) {
  const query = $('findInput')?.value || '';
  if (!query || !editor?.findNext) return;
  const found = editor.findNext(query, { backward });
  if (!found) toast(`Nenhuma ocorrência de “${query}”.`, 'info', 2200);
  editor.updateCursor?.();
}

function replaceInFind(all = false) {
  const query = $('findInput')?.value || '';
  const replacement = $('findReplaceInput')?.value || '';
  if (!query || !editor) return;
  if (all) {
    const count = editor.replaceAll?.(query, replacement) || 0;
    toast(count ? `${count} ocorrência(s) substituída(s).` : 'Nenhuma ocorrência para substituir.', count ? 'success' : 'info', 2400);
  } else {
    const replaced = editor.replaceCurrent?.(query, replacement);
    if (!replaced) toast('Nenhuma ocorrência para substituir.', 'info', 2200);
  }
  refreshProblems();
  scheduleSplitRender();
}

function focusGlobalSearch() {
  setView('search', { forceOpen: true });
  window.setTimeout(() => {
    $('globalSearchInput')?.focus();
    $('globalSearchInput')?.select?.();
  }, 30);
  renderSearchResults();
}

function openQuickOpen() {
  closeMenus();
  const { overlay, close } = openModal({
    title: 'Abrir arquivo',
    body: `<input id="quickOpenInput" class="palette-input" placeholder="Digite o nome da redação…" autocomplete="off" spellcheck="false" />
      <div id="quickOpenList" class="palette-list"></div>`,
    onMount: ({ overlay, close }) => {
      const input = overlay.querySelector('#quickOpenInput');
      const list = overlay.querySelector('#quickOpenList');
      let filtered = state.essays.slice();
      let active = 0;
      const render = () => {
        const query = input.value.toLowerCase().trim();
        filtered = state.essays.filter((essay) => {
          const haystack = `${essay.fileName} ${essay.theme}`.toLowerCase();
          return haystack.includes(query);
        });
        active = Math.min(active, Math.max(0, filtered.length - 1));
        list.innerHTML =
          filtered.length === 0
            ? '<div class="empty-state">Nenhuma redação encontrada.</div>'
            : filtered
                .map(
                  (essay, index) =>
                    `<button class="palette-item ${index === active ? 'active' : ''}" data-open-essay="${escapeAttr(
                      essay.id
                    )}">
                      <span>${escapeHtml(essay.fileName)}</span>
                      <span class="palette-hint">${escapeHtml(shortTheme(essay.theme, 38))}</span>
                    </button>`
                )
                .join('');
      };
      const choose = (id) => {
        close();
        activateEssay(id);
      };
      render();
      input.focus();
      input.addEventListener('input', () => {
        active = 0;
        render();
      });
      input.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          active = Math.min(active + 1, Math.max(0, filtered.length - 1));
          render();
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          active = Math.max(active - 1, 0);
          render();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          if (filtered[active]) choose(filtered[active].id);
        } else if (event.key === 'Escape') {
          close();
        }
      });
      list.addEventListener('click', (event) => {
        const item = event.target.closest('[data-open-essay]');
        if (item) choose(item.dataset.openEssay);
      });
    }
  });
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });
}

let splitRenderTimer = null;
function scheduleSplitRender() {
  if (!splitOpen) return;
  window.clearTimeout(splitRenderTimer);
  splitRenderTimer = window.setTimeout(() => renderSplit(), 220);
}

/* ------------------------------------------------------------------ */
/* Eventos estáticos                                                   */
/* ------------------------------------------------------------------ */

let staticEventsBound = false;

function bindStaticEvents() {
  if (staticEventsBound) return;
  staticEventsBound = true;

  // Menus
  document.querySelectorAll('.menu-btn').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (button.classList.contains('open')) {
        closeMenus();
      } else {
        openMenu(button);
      }
    });
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('#menuDropdown') && !event.target.closest('.menu-btn')) closeMenus();
    if (!event.target.closest('#tutorMenu') && !event.target.closest('#tutorMenuBtn')) closeTutorMenu();
  });
  window.addEventListener('resize', () => {
    closeMenus();
    const workbench = $('workbench');
    if (!workbench) return;
    if (window.innerWidth > 980) {
      workbench.classList.remove('mobile-sidebar');
      workbench.classList.toggle('sidebar-collapsed', Boolean(state.ui.sidebarCollapsed));
    } else {
      workbench.classList.remove('sidebar-collapsed');
    }
    applyLayoutWidths();
    applyPanelHeight();
    syncPanelChrome();
    updateLayoutButtons();
  });

  // Layout: alternar painéis e redimensionar
  $('mobileMenuBtn')?.addEventListener('click', openPalette);
  if ($('toggleExplorerBtn')) $('toggleExplorerBtn').addEventListener('click', toggleSidebar);
  if ($('toggleChatBtn')) $('toggleChatBtn').addEventListener('click', toggleChat);
  initResizer('sidebarResize', 'sidebar');
  initResizer('chatResize', 'chat');
  initPanelResizer();

  // Explorador
  $('newEssayBtn').addEventListener('click', () => openNewEssayModal());
  $('emptyNewEssayBtn').addEventListener('click', () => openNewEssayModal());

  $('fileTree').addEventListener('click', (event) => {
    const deleteButton = event.target.closest('[data-delete-id]');
    if (deleteButton) {
      event.stopPropagation();
      deleteEssay(deleteButton.dataset.deleteId);
      return;
    }
    const item = event.target.closest('[data-essay-id]');
    if (item) activateEssay(item.dataset.essayId);
  });

  $('tabs').addEventListener('click', (event) => {
    const closeButton = event.target.closest('[data-close-id]');
    if (closeButton) {
      event.stopPropagation();
      closeTab(closeButton.dataset.closeId);
      return;
    }
    const tab = event.target.closest('[data-tab-id]');
    if (tab) activateEssay(tab.dataset.tabId);
  });

  // Temas
  $('refreshThemesBtn').addEventListener('click', refreshThemes);
  $('themeList').addEventListener('click', (event) => {
    const card = event.target.closest('[data-theme-id]');
    if (!card) return;
    const id = card.dataset.themeId;
    const theme = themes.find((t) => String(t.id ?? '') === String(id));
    if (theme) applyTheme(theme);
  });
  $('applyCustomThemeBtn').addEventListener('click', () => applyCustomTheme($('customThemeInput').value));
  $('customThemeInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') applyCustomTheme($('customThemeInput').value);
  });
  $('emptyLessonBtn').addEventListener('click', runLesson);

  // Toolbar
  $('stageSelect').addEventListener('change', () => {
    const essay = ensureEssay();
    essay.stage = $('stageSelect').value;
    touchEssay(essay);
    refreshProblems();
    renderAll();
    persist();
    toast(`Etapa alterada para ${stageLabel(essay.stage)}.`, 'info');
  });

  $('verifyBtn').addEventListener('click', runVerify);

  // Chat
  $('chatSendBtn').addEventListener('click', handleChatSend);

  $('helpLevelSelect').addEventListener('change', () => {
    const level = Math.max(1, Math.min(4, Number($('helpLevelSelect').value) || 1));
    state.settings.helpLevel = level;
    persist();
    addOutput(`Nível de ajuda do tutor: ${level}.`);
    toast(
      level === 1
        ? 'O tutor vai apenas fazer perguntas, sem entregar respostas.'
        : level === 4
          ? 'O tutor pode dar um exemplo de outro texto, mas nunca reescreve o seu.'
          : `Nível de ajuda ${level} ativado.`,
      'info',
      3600
    );
  });

  $('helpMoreBtn').addEventListener('click', () => {
    const next = Math.min(4, (Number(state.settings.helpLevel) || 1) + 1);
    state.settings.helpLevel = next;
    if ($('helpLevelSelect')) $('helpLevelSelect').value = String(next);
    persist();
    sendChatMessage('Pode me dar mais ajuda sobre o ponto mais importante da minha redação agora?', {
      mode: 'chat',
      display: 'Pode me dar mais ajuda sobre o ponto mais importante?'
    });
  });
  $('tutorMenuBtn')?.addEventListener('click', (event) => {
    event.stopPropagation();
    const menu = $('tutorMenu');
    if (!menu) return;
    const open = menu.classList.toggle('hidden') === false;
    $('tutorMenuBtn').classList.toggle('active', open);
    $('tutorMenuBtn').setAttribute('aria-expanded', String(open));
  });
  $('tutorMenu')?.addEventListener('click', (event) => {
    const quick = event.target.closest('[data-quick]');
    if (quick) {
      closeTutorMenu();
      handleQuickAction(quick.dataset.quick);
    }
  });
  $('startLessonMenuBtn')?.addEventListener('click', () => {
    closeTutorMenu();
    runLesson();
  });
  $('closeChatBtn').addEventListener('click', toggleChat);
  $('newChatBtn').addEventListener('click', () => {
    const essay = activeEssay();
    if (!essay) {
      toast('Abra uma redação para iniciar uma conversa.', 'warning');
      return;
    }
    confirmDialog({
      title: 'Nova conversa',
      message: 'Limpar o histórico de chat deste arquivo? O texto da redação não será alterado.',
      confirmLabel: 'Limpar',
      onConfirm: () => {
        clearChat(state, essay.id);
        renderChat();
        persist();
        toast('Conversa reiniciada.', 'success');
      }
    });
  });
  $('chatInput').addEventListener('input', (event) => {
    const el = event.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(120, el.scrollHeight)}px`;
  });
  $('chatInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleChatSend();
    }
  });
  $('chatSuggestions').addEventListener('click', (event) => {
    const chip = event.target.closest('[data-suggestion]');
    if (!chip) return;
    closeTutorMenu();
    const text = chip.dataset.suggestion;
    if (text === 'Quero começar do zero') runLesson();
    else sendChatMessage(text);
  });

  // Painel inferior
  document.querySelectorAll('.panel-tab').forEach((tab) => {
    tab.addEventListener('click', () => openPanel(tab.dataset.panel));
  });
  $('togglePanelBtn').addEventListener('click', togglePanel);
  $('statusScore').addEventListener('click', () => openPanel('nota'));
  $('statusTutor')?.addEventListener('click', toggleChat);

  $('problemsList').addEventListener('click', (event) => {
    const item = event.target.closest('[data-problem-id]');
    if (!item) return;
    const problem = currentProblems.find((p) => p.id === item.dataset.problemId);
    if (!problem) return;
    if (problem.line) focusLine(problem.line);
    else if (problem.trecho) {
      const line = findLineByTrecho(activeEssay()?.text || '', problem.trecho);
      if (line) focusLine(line);
    }
  });

  $('metricsView').addEventListener('click', (event) => {
    const retry = event.target.closest('[data-retry-verify]');
    if (retry) {
      runVerify();
      return;
    }
    const focus = event.target.closest('[data-focus-line]');
    if (focus) {
      const line = Number(focus.dataset.focusLine);
      if (line) focusLine(line);
      return;
    }
    const item = event.target.closest('[data-error-index]');
    if (!item) return;
    const essay = activeEssay();
    const errors = essay?.lastAnalysis?.metricas_sistema?.erros_categorizados || [];
    const error = errors[Number(item.dataset.errorIndex)];
    if (!error) return;
    const line = Number(error.linha) || findLineByTrecho(essay.text, error.trecho);
    if (line) focusLine(line);
  });

  // Estatísticas
  $('refreshStatsBtn').addEventListener('click', renderStats);
  $('openDashboardBtn').addEventListener('click', openDashboard);

  // Configurações
  $('settingProvider').addEventListener('change', () => {
    state.settings.provider = $('settingProvider').value;
    const provider = providers.find((p) => p.id === state.settings.provider);
    if (provider && provider.configured === false) {
      toast('Esse provedor não tem chave configurada no servidor. A verificação pode falhar.', 'warning', 5200);
    }
    persist();
    updateStatusOnline();
    addOutput(`Provedor de IA alterado para ${state.settings.provider}.`);
  });

  $('settingModel').addEventListener('input', () => {
    state.settings.model = $('settingModel').value.trim();
    markDirty();
  });

  $('settingEditorEngine').addEventListener('change', () => {
    const value = $('settingEditorEngine').value;
    state.settings.editorEngine = value === 'monaco' || value === 'light' ? value : 'auto';
    persist();
    addOutput(`Motor do editor alterado para: ${state.settings.editorEngine}.`);
    setupEditor({ announce: true });
  });

  $('settingLiveCoach').addEventListener('change', () => {
    state.settings.liveCoach = $('settingLiveCoach').checked;
    persist();
    renderTutorLive();
    if (state.settings.liveCoach) {
      toast('Tutor local ao vivo ativado: diagnósticos viram perguntas enquanto você escreve.', 'info', 3600);
      scheduleProactiveNudge();
    } else {
      $('coachNudge')?.classList.add('hidden');
      toast('Tutor local ao vivo desativado.', 'info');
    }
  });

  $('settingTutorProactive').addEventListener('change', () => {
    state.settings.tutorProactive = $('settingTutorProactive').checked;
    persist();
    if (state.settings.tutorProactive) {
      scheduleProactiveNudge();
      toast('Intervenções proativas ativadas: o tutor aparece em pausas longas.', 'info', 3200);
    } else {
      window.clearTimeout(proactiveTimer);
      $('coachNudge')?.classList.add('hidden');
      toast('Intervenções proativas desativadas.', 'info');
    }
  });

  $('settingWordWrap').addEventListener('change', () => {
    state.settings.wordWrap = $('settingWordWrap').checked;
    applySettings();
    persist();
  });

  $('settingLiveAi').addEventListener('change', () => {
    state.settings.liveAi = $('settingLiveAi').checked;
    persist();
    if (state.settings.liveAi) {
      coachAiFailures = 0;
      currentAiCoach = null;
      currentAiCoachKey = '';
      toast('Coach ao vivo com IA ativado. A IA complementa o tutor local após pausas na digitação.', 'info', 5200);
      scheduleCoachAi();
    } else {
      window.clearTimeout(coachAiTimer);
      currentAiCoach = null;
      currentAiCoachKey = '';
      renderTutorLive();
      toast('Coach ao vivo com IA desativado. O tutor local continua ativo.', 'info');
    }
  });

  $('settingAutosave').addEventListener('change', () => {
    state.settings.autosave = $('settingAutosave').checked;
    persist();
  });

  $('settingMinimap').addEventListener('change', () => {
    state.settings.minimap = $('settingMinimap').checked;
    applySettings();
    updateEditorVisibility();
    persist();
  });

  $('settingFontSize').addEventListener('input', () => {
    state.settings.fontSize = Number($('settingFontSize').value) || DEFAULT_SETTINGS.fontSize;
    $('settingFontSizeValue').textContent = `${state.settings.fontSize}px`;
    applySettings();
    markDirty();
  });

  $('settingWebhook').addEventListener('change', () => {
    state.settings.recordToSheets = $('settingWebhook').checked;
    persist();
    toast(
      state.settings.recordToSheets
        ? 'As verificações serão registradas no webhook configurado.'
        : 'Registro no Google Sheets desativado para este dispositivo.',
      'info'
    );
  });

  $('settingMotivators').addEventListener('input', () => {
    state.settings.motivators = $('settingMotivators').value;
    markDirty();
  });

  $('testWebhookBtn').addEventListener('click', async () => {
    const button = $('testWebhookBtn');
    setBusy(button, true, 'Testando…');
    try {
      const result = await api.testWebhook();
      addOutput(`Webhook: ${result.status}.`, result.status === 'sent' ? 'success' : 'warn');
      toast(`Webhook respondeu com status "${result.status}".`, result.status === 'sent' ? 'success' : 'warning');
    } catch (error) {
      addOutput(`Teste de webhook falhou: ${error.message}`, 'error');
      toast(error.message, 'error', 6000);
    } finally {
      setBusy(button, false);
    }
  });

  $('resetDataBtn').addEventListener('click', () => {
    confirmDialog({
      title: 'Redefinir dados locais',
      message:
        'Isso apaga perfil, redações, configurações e históricos salvos neste navegador. Não afeta o banco do servidor.',
      confirmLabel: 'Apagar tudo',
      danger: true,
      onConfirm: () => {
        resetState();
        window.location.reload();
      }
    });
  });

  // Perfil
  $('editProfileBtn').addEventListener('click', editProfile);
  $('exportDataBtn').addEventListener('click', exportJson);
  $('logoutBtn').addEventListener('click', logout);

  // Layout: split view, zen, painel e status
  $('toggleSplitBtn')?.addEventListener('click', toggleSplit);
  $('toggleZenBtn')?.addEventListener('click', toggleZen);
  $('zenExitBtn')?.addEventListener('click', () => setZenMode(false));
  $('closeSplitBtn')?.addEventListener('click', () => setSplitOpen(false));
  $('secondarySelect')?.addEventListener('change', () => {
    splitTarget = $('secondarySelect').value || 'base';
    renderSplit();
  });
  // Busca global
  const runGlobalSearch = debounce(() => renderSearchResults(), 120);
  $('globalSearchInput')?.addEventListener('input', runGlobalSearch);
  $('globalSearchInput')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      renderSearchResults();
    } else if (event.key === 'Escape') {
      $('globalSearchInput')?.blur();
    }
  });
  $('globalSearchCase')?.addEventListener('change', () => renderSearchResults());
  $('clearSearchBtn')?.addEventListener('click', () => {
    if ($('globalSearchInput')) $('globalSearchInput').value = '';
    renderSearchResults();
    $('globalSearchInput')?.focus();
  });
  $('searchResults')?.addEventListener('click', (event) => {
    const item = event.target.closest('[data-search-essay]');
    if (!item) return;
    const line = Number(item.dataset.searchLine) || 1;
    activateEssay(item.dataset.searchEssay);
    window.setTimeout(() => focusLine(line), 150);
  });

  // Estrutura / outline
  $('refreshOutlineBtn')?.addEventListener('click', () => {
    refreshProblems();
    renderOutline();
  });
  $('outlineList')?.addEventListener('click', (event) => {
    const item = event.target.closest('[data-outline-line]');
    if (!item) return;
    const line = Number(item.dataset.outlineLine);
    if (line) focusLine(line);
  });

  // Histórico de versões
  $('saveVersionBtn')?.addEventListener('click', () => saveVersionPoint('Salvo manualmente'));
  $('versionList')?.addEventListener('click', (event) => {
    const diffBtn = event.target.closest('[data-version-diff]');
    if (diffBtn) {
      openSplitCompare(diffBtn.dataset.versionDiff);
      return;
    }
    const restoreBtn = event.target.closest('[data-version-restore]');
    if (restoreBtn) confirmRestoreVersion(restoreBtn.dataset.versionRestore);
  });

  // Extensões / pacotes de repertório
  $('refreshExtensionsBtn')?.addEventListener('click', async () => {
    await refreshKnowledge();
    toast('Pacotes de repertório recarregados.', 'success', 2200);
  });
  $('extensionList')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-pack-toggle]');
    if (button) toggleExtension(button.dataset.packToggle);
  });

  // Console / terminal adaptado
  $('terminalLog')?.addEventListener('click', () => $('terminalInput')?.focus());
  $('terminalInput')?.addEventListener('keydown', (event) => {
    const input = $('terminalInput');
    if (event.key === 'Enter') {
      event.preventDefault();
      const value = input.value;
      input.value = '';
      executeTerminal(value);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!terminalHistory.length) return;
      terminalHistoryIndex = Math.max(0, Math.min(terminalHistory.length - 1, terminalHistoryIndex - 1));
      input.value = terminalHistory[terminalHistoryIndex] || '';
      window.setTimeout(() => input.setSelectionRange(input.value.length, input.value.length), 0);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!terminalHistory.length) return;
      if (terminalHistoryIndex < terminalHistory.length - 1) {
        terminalHistoryIndex += 1;
        input.value = terminalHistory[terminalHistoryIndex] || '';
      } else {
        terminalHistoryIndex = terminalHistory.length;
        input.value = '';
      }
    }
  });

  // Tutor ao vivo e ações rápidas
  $('tutorLiveGoBtn')?.addEventListener('click', () => {
    const line = Number($('tutorLive')?.dataset.line);
    if (line) focusLine(line);
  });
  $('tutorLiveAskBtn')?.addEventListener('click', () => askCoachInChat());
  $('tutorLiveDismissBtn')?.addEventListener('click', () => {
    if (currentCoach) dismissedCoachKey = currentCoach.key;
    $('coachNudge')?.classList.add('hidden');
    renderTutorLive();
  });
  $('coachNudge')?.addEventListener('click', handleNudgeClick);

  // Barra de localizar/substituir do editor leve
  $('findInput')?.addEventListener('input', () => runFind(false));
  $('findInput')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      runFind(event.shiftKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeFindBar();
    }
  });
  $('findReplaceInput')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      replaceInFind(event.shiftKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeFindBar();
    }
  });
  $('findNextBtn')?.addEventListener('click', () => runFind(false));
  $('findPrevBtn')?.addEventListener('click', () => runFind(true));
  $('replaceOneBtn')?.addEventListener('click', () => replaceInFind(false));
  $('replaceAllBtn')?.addEventListener('click', () => replaceInFind(true));
  $('findCloseBtn')?.addEventListener('click', closeFindBar);

  // Atalhos globais
  document.addEventListener('keydown', (event) => {
    const mod = event.ctrlKey || event.metaKey;
    const key = String(event.key || '').toLowerCase();

    if (pendingChord) {
      pendingChord = false;
      window.clearTimeout(chordTimer);
      if (key === 'z') {
        event.preventDefault();
        toggleZen();
        return;
      }
    }

    if (event.key === 'Escape') {
      closeMenus();
      const modals = document.querySelectorAll('.modal-overlay');
      if (modals.length > 0) {
        const top = modals[modals.length - 1];
        if (typeof top._close === 'function') top._close();
        else top.remove();
        return;
      }
      if (!$('findBar')?.classList.contains('hidden')) {
        closeFindBar();
        return;
      }
      if (zenMode) {
        setZenMode(false);
        return;
      }
      $('coachNudge')?.classList.add('hidden');
      return;
    }

    if (!mod) return;

    // Não sequestra atalhos enquanto o usuário digita em campos de modais.
    if (event.target instanceof Element && event.target.closest('.modal-overlay')) return;

    if (key === 'k' && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      pendingChord = true;
      window.clearTimeout(chordTimer);
      chordTimer = window.setTimeout(() => {
        pendingChord = false;
      }, 1600);
      return;
    }

    const target = event.target;
    const inField =
      target instanceof Element &&
      Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
    const inEditorField =
      target instanceof Element &&
      Boolean(target.closest('#editorInput, #findBar, #terminalInput, .monaco-editor'));
    if (inField && !inEditorField && key !== 'enter' && key !== 's') return;

    if (key === 'p' && event.shiftKey) {
      event.preventDefault();
      openPalette();
      return;
    }
    if (key === 'p') {
      event.preventDefault();
      openQuickOpen();
      return;
    }
    if (key === 'f' && event.shiftKey) {
      event.preventDefault();
      focusGlobalSearch();
      return;
    }
    if (key === 'f') {
      if (editor?.engine === 'monaco' && editor.isFocused?.()) return;
      event.preventDefault();
      openFindBar();
      return;
    }
    if (key === 'h') {
      if (editor?.engine === 'monaco' && editor.isFocused?.()) return;
      event.preventDefault();
      openFindBar({ replace: true });
      return;
    }
    if (key === 'o' && event.shiftKey) {
      event.preventDefault();
      setView('outline', { forceOpen: true });
      renderOutline();
      return;
    }
    if (key === 'e' && event.shiftKey) {
      event.preventDefault();
      setView('explorer', { forceOpen: true });
      return;
    }
    if (key === 'i' && event.shiftKey) {
      event.preventDefault();
      toggleChat();
      return;
    }
    if (key === 'enter') {
      event.preventDefault();
      if (editor?.isFocused?.() || $('editorInput') === document.activeElement || state.ui.chatOpen) runVerify();
      return;
    }
    if (key === 's') {
      event.preventDefault();
      saveVersionPoint('Salvo manualmente');
      return;
    }
    if (key === 'n') {
      event.preventDefault();
      openNewEssayModal();
      return;
    }
    if (key === 'j') {
      event.preventDefault();
      togglePanel();
      return;
    }
    if (key === 'b') {
      event.preventDefault();
      toggleSidebar();
      return;
    }
    if (key === ',') {
      event.preventDefault();
      setView('settings', { forceOpen: true });
      return;
    }
    if (key === '\\') {
      event.preventDefault();
      toggleSplit();
      return;
    }
  });

  window.addEventListener('beforeunload', () => {
    persist();
  });
}

/* ------------------------------------------------------------------ */
/* Bootstrap                                                           */
/* ------------------------------------------------------------------ */

normalizeState();
initWelcome();
