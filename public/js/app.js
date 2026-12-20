import { icons } from './icons.js';
import { api } from './api.js';
import { escapeHtml, escapeAttr, debounce, formatTime, formatDate } from './dom.js';
import { EssayEditor } from './editor.js';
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
  uid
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
let busy = { verify: false, chat: false, live: false };
let liveTimer = null;
let lastLiveAt = 0;
let liveFailures = 0;
let lastCursor = { line: 1, col: 1 };
let online = null;
let outputLog = [];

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
  if (!Number.isFinite(Number(state.ui.sidebarWidth))) state.ui.sidebarWidth = 286;
  if (!Number.isFinite(Number(state.ui.chatWidth))) state.ui.chatWidth = 372;
  if (!state.ui.view) state.ui.view = 'explorer';
  if (!Array.isArray(state.openEssayIds)) state.openEssayIds = [];
}

const LAYOUT_LIMITS = {
  sidebar: { min: 200, max: 560, default: 286 },
  chat: { min: 280, max: 640, default: 372 },
  minEditor: 320
};

function activitybarWidth() {
  const bar = $('activitybar');
  const width = bar?.getBoundingClientRect().width;
  return Number.isFinite(width) && width > 0 ? width : 48;
}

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
  const available = workbench.clientWidth - activitybarWidth() - other - LAYOUT_LIMITS.minEditor;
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
  document.querySelectorAll('.sidebar-view').forEach((section) => {
    section.classList.toggle('hidden', section.dataset.view !== state.ui.view);
  });
  document.querySelectorAll('.activity-btn[data-view]').forEach((button) => {
    button.classList.toggle('active', button.dataset.view === state.ui.view);
  });
  applyLayoutWidths();
  updateLayoutButtons();
}

function addOutput(text, kind = 'info') {
  outputLog.push({ at: new Date().toISOString(), text: String(text), kind });
  if (outputLog.length > 120) outputLog = outputLog.slice(-120);
  renderOutput();
}

function renderOutput() {
  const el = $('outputLog');
  if (!el) return;
  if (outputLog.length === 0) {
    el.innerHTML = '<div class="empty-state">A saída do tutor e os eventos do estúdio aparecem aqui.</div>';
    return;
  }
  el.innerHTML = outputLog
    .slice(-80)
    .map(
      (entry) =>
        `<div class="log-line ${escapeAttr(entry.kind)}"><span class="log-time">${escapeHtml(
          formatTime(entry.at)
        )}</span><span class="log-text">${escapeHtml(entry.text)}</span></div>`
    )
    .join('');
  el.scrollTop = el.scrollHeight;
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

function openModal({ title = '', body = '', footer = '', wide = false, onMount = null }) {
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

  const close = () => overlay.remove();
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
  const tabLogin = $('authTabLogin');
  const tabRegister = $('authTabRegister');
  const registerFields = $('registerFields');

  const setAuthMode = (mode) => {
    authMode = mode;
    $('welcomeError').classList.add('hidden');
    if (mode === 'register') {
      tabRegister.className = 'btn btn-primary';
      tabLogin.className = 'btn btn-ghost';
      registerFields.classList.remove('hidden');
    } else {
      tabLogin.className = 'btn btn-primary';
      tabRegister.className = 'btn btn-ghost';
      registerFields.classList.add('hidden');
    }
  };

  tabLogin.addEventListener('click', () => setAuthMode('login'));
  tabRegister.addEventListener('click', () => setAuthMode('register'));

  const submitBtn = $('welcomeSubmitBtn');
  const consentCheckbox = $('welcomeConsent');
  submitBtn.disabled = !consentCheckbox.checked;
  consentCheckbox.addEventListener('change', () => {
    submitBtn.disabled = !consentCheckbox.checked;
  });

  const oauthButtons = Array.from(document.querySelectorAll('[data-oauth]'));
  const setWelcomeError = (message) => {
    const el = $('welcomeError');
    if (!el) return;
    el.textContent = message;
    el.classList.remove('hidden');
  };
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
      if (!consentCheckbox.checked) {
        setWelcomeError('Você precisa aceitar os termos e a Política de Privacidade.');
        return;
      }
      const info = oauthStatus[provider];
      if (info && info.configured === false) {
        setWelcomeError(oauthErrorMessage('provider_not_configured', provider));
        return;
      }
      btn.disabled = true;
      window.location.href = `/api/auth/oauth/${provider}`;
    });
  }

  $('openPrivacyBtn').addEventListener('click', (e) => {
    e.preventDefault();
    $('privacyModal').classList.remove('hidden');
  });
  $('closePrivacyBtn').addEventListener('click', () => {
    $('privacyModal').classList.add('hidden');
  });

  let pendingVerifyEmail = '';
  let resendTimer = null;
  const startResendCooldown = (seconds = 60) => {
    const btn = $('resendCodeBtn');
    let left = Math.max(1, Math.ceil(seconds));
    clearInterval(resendTimer);
    btn.disabled = true;
    btn.textContent = `Reenviar (${left}s)`;
    resendTimer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(resendTimer);
        btn.disabled = false;
        btn.textContent = 'Reenviar';
      } else {
        btn.textContent = `Reenviar (${left}s)`;
      }
    }, 1000);
  };

  const showVerifyBox = (email, devCode, { emailSent = true, intro } = {}) => {
    pendingVerifyEmail = email;
    $('welcomeForm').classList.add('hidden');
    $('verifyEmailBox').classList.remove('hidden');
    $('verifyEmailTarget').textContent = email;
    const introEl = $('verifyIntro');
    if (introEl) {
      const base = intro || (emailSent
        ? 'Enviamos um código de 6 dígitos para o endereço abaixo. Confira também a caixa de spam.'
        : 'Digite o código de 6 dígitos enviado para o endereço abaixo ou clique em Reenviar.');
      introEl.dataset.base = base;
      introEl.innerHTML = `${base.replace(/</g, '&lt;')} <strong id="verifyEmailTarget"></strong>`;
      $('verifyEmailTarget').textContent = email;
    }
    const errEl = $('verifyError');
    errEl.classList.add('hidden');
    if (devCode) {
      errEl.textContent = `Código de verificação (dev): ${devCode}`;
      errEl.classList.remove('hidden');
    }
    if (emailSent) startResendCooldown(60);
    $('verifyCodeInput').focus();
  };

  $('verifyCodeBtn').addEventListener('click', async () => {
    const code = $('verifyCodeInput').value.trim();
    const errEl = $('verifyError');
    const btn = $('verifyCodeBtn');
    if (!/^\d{6}$/.test(code)) {
      errEl.textContent = 'Digite o código de 6 dígitos enviado por e-mail.';
      errEl.classList.remove('hidden');
      return;
    }
    btn.disabled = true;
    try {
      const data = await api.verifyEmail({ email: pendingVerifyEmail, code });
      state.profile = profileFromUser(data.user);
      persist();
      clearInterval(resendTimer);
      enterApp();
    } catch (err) {
      errEl.textContent = err.message || 'Código inválido.';
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });

  $('resendCodeBtn').addEventListener('click', async () => {
    const errEl = $('verifyError');
    const btn = $('resendCodeBtn');
    btn.disabled = true;
    try {
      const res = await api.resendVerification({ email: pendingVerifyEmail });
      const devMessage = res.devCode ? `Novo código (dev): ${res.devCode}` : '';
      errEl.textContent = [devMessage, res.message || 'Se o e-mail estiver cadastrado e não verificado, enviamos um novo código.']
        .filter(Boolean)
        .join(' ');
      errEl.classList.remove('hidden');
      startResendCooldown(60);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
      if (err.data?.retryAfterSeconds) {
        startResendCooldown(err.data.retryAfterSeconds);
      } else {
        btn.disabled = false;
      }
    }
  });

  $('openRecoveryBtn').addEventListener('click', (e) => {
    e.preventDefault();
    $('welcomeForm').classList.add('hidden');
    $('recoveryBox').classList.remove('hidden');
  });
  $('backToLoginBtn').addEventListener('click', () => {
    $('recoveryBox').classList.add('hidden');
    $('welcomeForm').classList.remove('hidden');
  });
  $('sendRecoveryBtn').addEventListener('click', async () => {
    const email = $('recoveryEmailInput').value.trim();
    const msgEl = $('recoveryMsg');
    const btn = $('sendRecoveryBtn');
    if (!email) {
      msgEl.textContent = 'Informe o e-mail cadastrado.';
      msgEl.classList.remove('hidden');
      return;
    }
    btn.disabled = true;
    try {
      const res = await api.forgotPassword({ email });
      $('recoveryResetFields').classList.remove('hidden');
      msgEl.textContent = res.devCode
        ? `Código de recuperação (dev): ${res.devCode}`
        : res.message || 'Se o e-mail existir, enviamos o código. Confira também a caixa de spam.';
      msgEl.classList.remove('hidden');
    } catch (err) {
      msgEl.textContent = err.message;
      msgEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });
  $('confirmRecoveryBtn').addEventListener('click', async () => {
    const email = $('recoveryEmailInput').value.trim();
    const code = $('recoveryCodeInput').value.trim();
    const newPassword = $('recoveryNewPassInput').value;
    const msgEl = $('recoveryMsg');
    const btn = $('confirmRecoveryBtn');
    if (!/^\d{6}$/.test(code)) {
      msgEl.textContent = 'Digite o código de 6 dígitos enviado por e-mail.';
      msgEl.classList.remove('hidden');
      return;
    }
    btn.disabled = true;
    try {
      await api.resetPassword({ email, code, newPassword });
      msgEl.textContent = 'Senha redefinida com sucesso! Volte ao login e entre com a nova senha.';
      msgEl.classList.remove('hidden');
      $('recoveryCodeInput').value = '';
      $('recoveryNewPassInput').value = '';
    } catch (err) {
      msgEl.textContent = err.message;
      msgEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });

  $('welcomeForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const username = $('welcomeUsername').value.trim();
    const email = $('welcomeEmail').value.trim();
    const password = $('welcomePassword').value;
    const displayName = $('welcomeName').value.trim() || username;
    const level = document.querySelector('input[name="welcomeLevel"]:checked')?.value || 'iniciante';
    const consent = $('welcomeConsent').checked;
    const error = $('welcomeError');

    if (!username || !password) {
      error.textContent = 'Informe usuário e senha.';
      error.classList.remove('hidden');
      return;
    }
    if (!consent) {
      error.textContent = 'Você precisa aceitar os termos e a Política de Privacidade.';
      error.classList.remove('hidden');
      return;
    }

    error.classList.add('hidden');
    try {
      if (authMode === 'register') {
        const data = await api.register({ username, email, password, displayName, level });
        if (data.requiresVerification) {
          const intro = !data.emailSent && data.devCode
            ? 'Conta criada sem envio de e-mail (modo desenvolvimento). Use o código abaixo para'
            : undefined;
          showVerifyBox(data.email, data.devCode, { emailSent: Boolean(data.emailSent), intro });
          return;
        }
      }
      const data = await api.login({ username, password });
      state.profile = profileFromUser(data.user, level);
      persist();
      enterApp();
    } catch (err) {
      if (err.data?.code === 'EMAIL_NOT_VERIFIED' && err.data?.email) {
        showVerifyBox(err.data.email, null, {
          emailSent: false,
          intro: 'Sua conta ainda não foi verificada. Digite o código de 6 dígitos enviado ao seu e-mail ou clique em Reenviar.'
        });
        return;
      }
      error.textContent = err.message || 'Falha na autenticação.';
      error.classList.remove('hidden');
    }
  });

  // Restaura a sessão real do servidor (cookie HttpOnly), não apenas o perfil local.
  (async () => {
    let sessionRestored = false;
    try {
      const data = await api.me();
      if (data?.user) {
        state.profile = profileFromUser(data.user);
        persist();
        enterApp();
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
    $('welcomeScreen').classList.remove('hidden');
    $('appShell').classList.add('hidden');
    if (oauthError) {
      setWelcomeError(oauthErrorMessage(oauthError, oauthProviderParam));
    } else if (oauthSuccess) {
      setWelcomeError('Login social concluído, mas não foi possível recuperar sua sessão. Entre novamente.');
    }
  })();
}

function enterApp() {
  $('welcomeScreen').classList.add('hidden');
  $('appShell').classList.remove('hidden');

  if (!editor) {
    editor = new EssayEditor({
      textarea: $('editorInput'),
      backdrop: $('editorBackdrop'),
      minimap: $('minimap'),
      onChange: handleEditorChange,
      onCursor: handleCursor
    });
  }

  applySettings();
  applyUiState();
  syncEditor();
  renderAll();
  syncSettingsForm();
  renderProfile();
  bindStaticEvents();

  addOutput('Estúdio iniciado. Dicas locais ativas; verificação usa o motor de IA configurado.');
  refreshThemes();
  refreshHealth();
  updateStatusOnline();

  window.setTimeout(() => {
    const essay = activeEssay();
    if (essay) editor.focusLine(1);
    else $('emptyNewEssayBtn').focus();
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
  const best = analyzed.reduce(
    (max, e) => Math.max(max, e.lastAnalysis?.metricas_sistema?.nota_total || 0),
    0
  );

  el.innerHTML = `<div class="profile-avatar">${escapeHtml(initials)}</div>
    <div>
      <div class="profile-name">${escapeHtml(profile.name)}</div>
      <div class="profile-level">Nível ${escapeHtml(levelLabel(profile.level))} · ${escapeHtml(
    levelShort(profile.level)
  )}</div>
    </div>
    <div class="profile-stats">
      ${state.essays.length} arquivo(s) de redação<br>
      ${analyzed.length} verificação(ões) · melhor nota ${best || '—'}/1000
    </div>`;

  $('titlebarLevel').textContent = levelShort(profile.level);
  $('statusLevel').textContent = levelLabel(profile.level);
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
  populateThemeSelect();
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
      el.textContent = '● Tutor ON';
      el.style.color = '#d7f5df';
    } else {
      el.textContent = '● Tutor OFF';
      el.style.color = '#ffd0c8';
    }
  }
  const providerPill = $('titlebarProvider');
  if (providerPill) {
    providerPill.textContent = providerLabel(state.settings.provider);
    providerPill.classList.toggle('offline', online === false);
  }
  const statusProvider = $('statusProvider');
  if (statusProvider) statusProvider.textContent = providerLabel(state.settings.provider);
}

function renderThemeList() {
  const el = $('themeList');
  if (!el) return;
  const essay = activeEssay();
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

function populateThemeSelect() {
  const select = $('themeSelect');
  if (!select) return;

  const current = activeEssay();
  const extra = [];
  if (current?.theme && !themes.some((t) => t.titulo === current.theme)) {
    extra.push({ id: '', titulo: current.theme, ano_referencia: null, custom: true });
  }

  const options = [
    '<option value="__free" data-title="Tema livre ENEM">Tema livre ENEM</option>',
    ...themes.map(
      (t) =>
        `<option value="${escapeAttr(t.id ?? '')}" data-title="${escapeAttr(t.titulo)}">${
          t.ano_referencia ? `${t.ano_referencia} · ` : ''
        }${escapeHtml(shortTheme(t.titulo, 62))}</option>`
    ),
    ...extra.map(
      (t) => `<option value="__current" data-title="${escapeAttr(t.titulo)}">Personalizado · ${escapeHtml(shortTheme(t.titulo, 50))}</option>`
    )
  ];
  select.innerHTML = options.join('');
  syncToolbar();
}

function applySettings() {
  if (!editor) return;
  const s = state.settings;
  editor.setFontSize(s.fontSize);
  editor.setMinimapEnabled(s.minimap);
  document.documentElement.style.setProperty('--editor-font-size', `${s.fontSize}px`);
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
  if ($('settingLiveAi')) $('settingLiveAi').checked = Boolean(s.liveAi);
  if ($('settingAutosave')) $('settingAutosave').checked = Boolean(s.autosave);
  if ($('settingMinimap')) $('settingMinimap').checked = Boolean(s.minimap);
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
  populateThemeSelect();
  renderToolbar();
  renderDocMeta();
  renderThemeList();
  renderChat();
  refreshProblems();
  renderMetrics();
  renderStatus();
  if (state.ui.view === 'stats') renderStats();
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
  const stats = $('docStats');
  if (stats) {
    const words = essay ? countWords(essay.text) : 0;
    const lines = essay ? estimateLines(essay.text) : 0;
    stats.textContent = `${words} palavras • ~${lines} linhas`;
  }
  $('verifyBtn').disabled = !essay || busy.verify;
  if ($('startFromZeroBtn')) $('startFromZeroBtn').disabled = busy.chat;
}

function syncToolbar() {
  const essay = activeEssay();
  const themeSelect = $('themeSelect');
  const stageSelect = $('stageSelect');

  if (stageSelect && stageSelect.options.length === 0) {
    stageSelect.innerHTML = STAGES.map(
      (stage) => `<option value="${stage.id}">${escapeHtml(stage.label)}</option>`
    ).join('');
  }
  if (stageSelect) stageSelect.value = essay?.stage || 'completa';

  if (themeSelect) {
    if (!essay) {
      themeSelect.value = '__free';
    } else if (essay.themeId && themeSelect.querySelector(`option[value="${essay.themeId}"]`)) {
      themeSelect.value = String(essay.themeId);
    } else if (themeSelect.querySelector('option[value="__current"]')) {
      themeSelect.value = '__current';
    } else if (themes.some((t) => t.titulo === essay.theme)) {
      const match = themes.find((t) => t.titulo === essay.theme);
      themeSelect.value = String(match.id ?? '');
    } else {
      themeSelect.value = '__free';
    }
  }

  const badge = $('docContextBadge');
  if (badge) {
    badge.textContent = essay
      ? `${shortTheme(essay.theme || 'Tema livre ENEM', 42)} • ${stageShort(essay.stage || 'completa')}`
      : 'Sem redação ativa';
  }
}

function renderDocMeta() {
  const el = $('docMeta');
  if (!el) return;
  const essay = activeEssay();
  if (!essay) {
    el.innerHTML = '<span class="muted">Nenhum documento aberto.</span>';
    return;
  }
  const total = essay.lastAnalysis?.metricas_sistema?.nota_total;
  const risk = essay.lastAnalysis?.metricas_sistema?.risco_nota_zero;
  el.innerHTML = `<div><strong>Tema:</strong> ${escapeHtml(essay.theme)}</div>
    <div><strong>Etapa:</strong> ${escapeHtml(stageLabel(essay.stage))}</div>
    <div><strong>Linhas estimadas:</strong> ~${estimateLines(essay.text)} / 30</div>
    <div><strong>Última nota:</strong> ${total ?? '—'}${total !== undefined ? '/1000' : ''}</div>
    <div><strong>Atualizado:</strong> ${escapeHtml(formatDate(essay.updatedAt))}</div>
    ${risk ? '<div style="color:#f48771"><strong>Risco de nota zero</strong></div>' : ''}
    ${essay.sessionId ? `<div class="muted">Sessão ${escapeHtml(essay.sessionId.slice(0, 8))}…</div>` : ''}`;
}

function createNewEssay(options = {}) {
  const essay = createEssay({ ...options, essays: state.essays });
  state.essays.unshift(essay);
  state.openEssayIds.push(essay.id);
  state.activeEssayId = essay.id;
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
  $('editorEmpty').classList.toggle('hidden', hasEssay);
  $('codeEditor').classList.toggle('hidden', !hasEssay);
  const minimap = $('minimap');
  if (minimap) minimap.classList.toggle('hidden', !hasEssay || !state.settings.minimap);

  if (!editor) return;
  editor.setValue(hasEssay ? essay.text : '');
  if (hasEssay) {
    window.setTimeout(() => {
      const pos = essay.text.length;
      $('editorInput').setSelectionRange(pos, pos);
      editor.updateCursor();
    }, 20);
  }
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
  renderToolbar();
  refreshProblems();
  renderDocMeta();
  scheduleLiveAnalysis();
}

function handleCursor(cursor) {
  lastCursor = cursor;
  $('statusCursor').textContent = `Ln ${cursor.line}, Col ${cursor.col}`;
  $('statusWords').textContent = `${cursor.words} palavras`;
  $('statusLines').textContent = `~${cursor.lines} linhas`;
}

function focusLine(line) {
  if (!editor || !activeEssay()) return;
  editor.focusLine(line || 1);
}

/* ------------------------------------------------------------------ */
/* Problemas e dicas                                                   */
/* ------------------------------------------------------------------ */

function mapAiProblems(metricas, text) {
  const errors = Array.isArray(metricas?.erros_categorizados) ? metricas.erros_categorizados : [];
  return errors.map((error, index) => {
    const severity =
      error.gravidade === 'grave' ? 'error' : error.gravidade === 'leve' ? 'info' : 'warning';
    const line = Number(error.linha) || findLineByTrecho(text, error.trecho);
    return {
      id: `ia_${index}_${error.codigo_erro}`,
      source: error.origem === 'sistema' ? 'sistema' : 'ia',
      severity,
      competencia: error.competencia || 'GERAL',
      code: error.codigo_erro,
      message: error.descricao || 'Apontamento do tutor.',
      hint: error.trecho ? `Trecho: “${error.trecho}”` : null,
      line: line || null,
      trecho: error.trecho || null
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

function refreshProblems() {
  const essay = activeEssay();
  if (!essay) {
    currentProblems = [];
  } else {
    const lint = lintEssay({
      text: essay.text,
      stage: essay.stage,
      connectives: connectivesCache
    });
    const ai = [...(essay.aiProblems || []), ...(essay.liveProblems || [])];
    currentProblems = dedupeProblems([...lint, ...ai]);
  }

  if (editor) editor.setProblems(currentProblems);
  renderProblems();
  renderGhost();
  renderStatus();
}

function renderProblems() {
  const el = $('problemsList');
  if (!el) return;
  const counts = countSeverities(currentProblems);
  const badge = $('problemsCount');
  if (badge) badge.textContent = String(currentProblems.length);

  if (currentProblems.length === 0) {
    el.innerHTML = `<div class="empty-state">${
      activeEssay()
        ? 'Nenhum problema evidente até aqui. Continue escrevendo e verifique com o tutor ao final.'
        : 'Abra ou crie uma redação para receber apontamentos por linha.'
    }</div>`;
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
            <span class="source-badge ${problem.source === 'ia' ? 'ia' : ''}">${
        problem.source === 'ia' ? 'IA' : problem.source === 'sistema' ? 'Sistema' : 'Local'
      }</span>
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

function renderGhost() {
  const el = $('ghostHint');
  if (!el) return;
  const essay = activeEssay();
  if (!essay) {
    el.classList.add('hidden');
    return;
  }
  const hint = topSuggestion(currentProblems, {
    text: essay.text,
    stage: essay.stage,
    level: state.profile?.level || 'intermediario'
  });
  if (!hint) {
    el.classList.add('hidden');
    return;
  }
  el.classList.remove('hidden');
  el.dataset.line = hint.line || '';
  el.dataset.message = hint.message || '';
  const textEl = $('ghostHintText');
  if (textEl) textEl.textContent = hint.message;
  const goBtn = $('ghostGoBtn');
  if (goBtn) goBtn.disabled = !hint.line;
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
    const maximo = metrics.nota_maxima || 1000;
    parts.push(`**Nota estimada: ${metrics.nota_total ?? 0}/${maximo}**`);
    if (metrics.faixa_nota && metrics.confianca) {
      parts.push(
        `Faixa provável: ${metrics.faixa_nota.minimo}–${metrics.faixa_nota.maximo} (confiança ${metrics.confianca}).`
      );
    }
    if (metrics.risco_nota_zero) {
      parts.push(`⚠️ **Risco de nota zero:** ${metrics.motivo_zero || 'revise as regras de anulação.'}`);
    }
    if (fb.elogio_pontual) {
      const cite = fb.acerto_verificado && fb.trecho_acerto ? ` — “${fb.trecho_acerto}”` : '';
      parts.push(`**Ponto forte:** ${fb.elogio_pontual}${cite}`);
    }
    if (Array.isArray(metrics.competencias_nao_aplicaveis) && metrics.competencias_nao_aplicaveis.length) {
      parts.push(
        `Nesta etapa, ${metrics.competencias_nao_aplicaveis
          .map((key) => key.toUpperCase())
          .join(', ')} não pode(m) ser avaliada(s) por inteiro.`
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
    parts.push('Apontei os detalhes no painel Problemas e em Métricas, com linha e trecho.');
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
  if (estimateLines(text) < 8 && essay.stage === 'completa') {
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
    const total = result.metricas_sistema?.nota_total || 0;
    const maximo = result.metricas_sistema?.nota_maxima || 1000;
    essay.bestScore = Math.max(essay.bestScore || 0, total);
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
      `Verificação concluída: ${total}/${maximo} · ${result.provider}/${result.model || 'modelo padrão'} · ${
        result.auditoria?.evidencias?.aceitos ?? 0
      } evidência(s) válida(s) · ${Math.round(result.latencyMs || 0)} ms.`,
      total > 0 ? 'success' : 'warn'
    );
    if (result.persistence?.warning) addOutput(result.persistence.warning, 'warn');

    renderAll();
    openPanel('metrics');
    syncEditorSelection();
    persist();
    toast(
      `Nota estimada: ${total}/${maximo}. Veja onde perdeu pontos em Métricas.`,
      total >= 560 ? 'success' : 'warning',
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
    openPanel('metrics');
    persist();
  } finally {
    busy.verify = false;
    setBusy(button, false);
    renderToolbar();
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
  const context = $('chatContext');
  const helpSelect = $('helpLevelSelect');
  if (helpSelect) helpSelect.value = String(state.settings.helpLevel || 1);
  if (context) {
    context.textContent = essay
      ? `${shortTheme(essay.theme, 44)} • ${stageShort(essay.stage)} • ${levelShort(
          state.profile?.level || 'intermediario'
        )}`
      : 'Nenhum arquivo aberto • Tutor pronto';
  }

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
        const meta = [
          'Tutor',
          formatTime(message.at),
          message.provider ? providerLabel(message.provider) : null,
          message.latencyMs ? `${Math.round(message.latencyMs)} ms` : null
        ]
          .filter(Boolean)
          .join(' • ');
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
/* Tempo real (opcional)                                               */
/* ------------------------------------------------------------------ */

function scheduleLiveAnalysis() {
  if (!state.settings.liveAi) return;
  const essay = activeEssay();
  if (!essay || essay.text.trim().length < 120) return;
  if (busy.live || busy.verify) return;
  clearTimeout(liveTimer);
  liveTimer = window.setTimeout(runLiveAnalysis, 2800);
}

async function runLiveAnalysis() {
  const essay = activeEssay();
  if (!essay || busy.live || busy.verify) return;
  if (!state.settings.liveAi) return;
  if (Date.now() - lastLiveAt < 25000) return;
  if (essay.liveFingerprint === essay.text) return;

  busy.live = true;
  lastLiveAt = Date.now();
  try {
    const result = await api.analyze({
      sessionId: essay.sessionId || undefined,
      studentName: state.profile?.name || 'Estudante',
      themeId: essay.themeId || null,
      tema: essay.theme,
      etapa: essay.stage,
      essayText: essay.text,
      provider: state.settings.provider || undefined,
      model: state.settings.model || undefined,
      recordToSheets: false,
      nivelAluno: state.profile?.level || 'intermediario',
      nivelAjuda: state.settings.helpLevel || 1,
      mode: 'live'
    });
    // O modo live não persiste sessão no banco; não sobrescreve a sessão da verificação.
    essay.liveProblems = mapAiProblems(result.metricas_sistema, essay.text).slice(0, 3);
    essay.liveFingerprint = essay.text;
    liveFailures = 0;
    addOutput('Dica em tempo real recebida do tutor.', 'success');
    refreshProblems();
    persist();
  } catch (error) {
    liveFailures += 1;
    addOutput(`Dica em tempo real indisponível: ${error.message}`, 'warn');
    if (liveFailures >= 2) {
      state.settings.liveAi = false;
      syncSettingsForm();
      persist();
      toast('Desliguei a verificação em tempo real após falhas consecutivas para não gastar cota.', 'warning', 6000);
    }
  } finally {
    busy.live = false;
  }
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
  const total = Number(m.nota_total) || 0;
  const maximo = Number(m.nota_maxima) || 1000;
  const cls = scoreClass(total);
  const errors = Array.isArray(m.erros_categorizados) ? m.erros_categorizados : [];
  const elements = m.elementos_c5_presentes || {};
  const naoAplicaveis = new Set(m.competencias_nao_aplicaveis || []);

  const prevAnalysis = essay.previousAnalysis;
  const prev = prevAnalysis?.metricas_sistema;
  const prevComparable = Boolean(
    prev && prev.nota_total != null && prevAnalysis.etapa === analysis.etapa
  );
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
    if (naoAplicaveis.has(key) || m[comp.key] == null) {
      return `<div class="comp-row na">
        <span>${escapeHtml(comp.label)}</span>
        <span class="comp-bar"><span class="comp-fill na" style="width:0%"></span></span>
        <span class="comp-value">n/a</span>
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
    return `<div class="comp-row">
        <span>${escapeHtml(comp.label)}</span>
        <span class="comp-bar"><span class="comp-fill ${barClass}" style="width:${pct}%"></span></span>
        <span class="comp-value">${value}/200${deltaHtml}</span>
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
    : `<div class="empty-state" style="padding:8px">A C5 não se aplica à etapa atual: não há conclusão para avaliar.</div>`;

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
      ? '<div class="empty-state" style="padding:8px">Nenhum erro categorizado pelo tutor.</div>'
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
    m.faixa_nota && m.confianca
      ? `<span class="confidence">Faixa provável ${m.faixa_nota.minimo}–${m.faixa_nota.maximo} · confiança ${escapeHtml(
          m.confianca
        )}</span>`
      : '';
  const auditoria = analysis.auditoria
    ? `<span class="audit">Prompt ${escapeHtml(analysis.auditoria.prompt_version || '—')} · Matriz ${escapeHtml(
        analysis.auditoria.matriz_version || '—'
      )} · ${analysis.auditoria.evidencias?.aceitos ?? 0} evidência(s)</span>`
    : '';
  const goal = total >= 800 ? 'Meta 800+ alcançada' : `Faltam ${Math.max(0, 800 - total)} pontos para 800`;

  const rank = { grave: 0, media: 1, leve: 2 };
  const prioridades = errors
    .map((error, index) => ({ error, index }))
    .sort((a, b) => (rank[a.error.gravidade] ?? 9) - (rank[b.error.gravidade] ?? 9))
    .slice(0, 3)
    .map(({ error, index }) => {
      const line = Number(error.linha) || findLineByTrecho(essay.text, error.trecho);
      return `<button class="priority-item" data-error-index="${index}">
          <span class="priority-rank">${escapeHtml(error.competencia || 'GERAL')}</span>
          <span class="priority-text">${escapeHtml(error.descricao || 'Apontamento do tutor.')}</span>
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

  el.innerHTML = `<div class="score-hero">
      <div class="score-big ${cls}">${total}</div>
      <div class="score-caption">
        <strong>Nota estimada / ${maximo}</strong>
        <span>${escapeHtml(stageLabel(essay.stage))} · ${escapeHtml(analysis.provider || '')} ${
    analysis.model ? `/ ${escapeHtml(analysis.model)}` : ''
  }</span>
        ${faixa}
        ${evolucao}
      </div>
      <div class="score-meta">
        ${escapeHtml(formatDate(analysis.at))}<br>
        ${analysis.latencyMs ? `${Math.round(analysis.latencyMs)} ms` : ''}
      </div>
    </div>

    ${erroAnterior}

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

    <div class="metric-goal">
      <span>${escapeHtml(goal)}</span>
      <span class="goal-bar"><span class="goal-fill" style="width:${Math.min(
        100,
        (total / Math.max(maximo, 1)) * 100
      )}%"></span></span>
    </div>

    <div class="metric-footnote">
      <span>Nota formativa estimada por IA, não é correção oficial do INEP.</span>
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

  const completas = analyzed.filter((e) => (e.lastAnalysis?.etapa || e.stage) === 'completa');
  const totals = completas.map((e) => e.lastAnalysis?.metricas_sistema?.nota_total || 0);
  const best = totals.length ? Math.max(...totals) : 0;
  const avg = totals.length
    ? Math.round(totals.reduce((sum, value) => sum + value, 0) / totals.length)
    : 0;

  summary.innerHTML = `<div class="stat-card"><span>Verificações</span><strong>${analyzed.length}</strong></div>
    <div class="stat-card"><span>Melhor nota</span><strong>${best}</strong></div>
    <div class="stat-card"><span>Média (completas)</span><strong>${avg}</strong></div>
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

function openPanel(name) {
  activePanel = name;
  $('bottomPanel').classList.remove('collapsed');
  const toggle = $('togglePanelBtn');
  if (toggle) {
    toggle.innerHTML = icons.chevronDown;
    toggle.title = 'Recolher painel (Ctrl+J)';
  }
  document.querySelectorAll('.panel-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.panel === name);
  });
  document.querySelectorAll('.panel-view').forEach((view) => {
    view.classList.toggle('hidden', view.dataset.panelView !== name);
  });
  if (name === 'metrics') renderMetrics();
  if (name === 'problems') renderProblems();
  if (name === 'output') renderOutput();
}

function togglePanel() {
  const panel = $('bottomPanel');
  panel.classList.toggle('collapsed');
  const button = $('togglePanelBtn');
  if (button) {
    button.innerHTML = panel.classList.contains('collapsed') ? icons.chevronRight : icons.chevronDown;
    button.title = panel.classList.contains('collapsed') ? 'Expandir painel (Ctrl+J)' : 'Recolher painel (Ctrl+J)';
  }
}

function renderStatus() {
  const essay = activeEssay();
  const counts = countSeverities(currentProblems);
  const total = essay?.lastAnalysis?.metricas_sistema?.nota_total;

  $('statusTheme').textContent = essay ? shortTheme(essay.theme, 48) : 'Tema livre';
  $('statusTheme').title = essay?.theme || 'Tema livre';
  $('statusStage').textContent = stageShort(essay?.stage || 'completa');
  $('statusProblems').textContent = `${currentProblems.length} problema${currentProblems.length === 1 ? '' : 's'}`;
  $('statusProblems').title = `${counts.errors} erro(s), ${counts.warnings} aviso(s), ${counts.infos} dica(s)`;
  $('statusWords').textContent = `${essay ? countWords(essay.text) : 0} palavras`;
  $('statusLines').textContent = `~${essay ? estimateLines(essay.text) : 0} linhas`;
  $('statusScore').textContent = total !== undefined ? `${total} / 1000` : '— / 1000';
  $('statusScore').title =
    total !== undefined ? 'Abrir métricas da última verificação' : 'Nenhuma verificação neste arquivo';
  $('statusLevel').textContent = levelLabel(state.profile?.level || 'intermediario');
  $('titlebarLevel').textContent = levelShort(state.profile?.level || 'intermediario');
  $('statusProvider').textContent = providerLabel(state.settings.provider);
  $('titlebarProvider').textContent = providerLabel(state.settings.provider);
  $('statusCursor').textContent = `Ln ${lastCursor.line}, Col ${lastCursor.col}`;

  const docStats = $('docStats');
  if (docStats && essay) {
    docStats.textContent = `${countWords(essay.text)} palavras • ~${estimateLines(essay.text)} linhas`;
  }
  const title = $('titlebarTitle');
  if (title) title.textContent = essay ? `${essay.fileName} — Estúdio de Redação` : 'Estúdio de Redação';
}

/* ------------------------------------------------------------------ */
/* Navegação lateral                                                   */
/* ------------------------------------------------------------------ */

function setView(view) {
  if (view === 'chat') {
    openChat();
    return;
  }

  const workbench = $('workbench');
  const sidebar = $('sidebar');
  if (!sidebar) return;

  const narrow = window.innerWidth <= 980;

  if (narrow) {
    const alreadyOpen = workbench.classList.contains('mobile-sidebar') && state.ui.view === view;
    state.ui.view = view;
    workbench.classList.toggle('mobile-sidebar', !alreadyOpen);
    state.ui.sidebarCollapsed = false;
    workbench.classList.remove('sidebar-collapsed');
    if (state.ui.chatOpen) {
      state.ui.chatOpen = false;
      workbench.classList.add('chat-closed');
    }
  } else {
    workbench.classList.remove('mobile-sidebar');
    if (state.ui.sidebarCollapsed || state.ui.view === view) {
      state.ui.sidebarCollapsed = !state.ui.sidebarCollapsed;
      workbench.classList.toggle('sidebar-collapsed', state.ui.sidebarCollapsed);
    }
    if (!state.ui.sidebarCollapsed) {
      state.ui.view = view;
    }
  }

  document.querySelectorAll('.sidebar-view').forEach((section) => {
    section.classList.toggle('hidden', section.dataset.view !== state.ui.view);
  });
  document.querySelectorAll('.activity-btn[data-view]').forEach((button) => {
    button.classList.toggle('active', button.dataset.view === state.ui.view);
  });

  applyLayoutWidths();
  updateLayoutButtons();
  if (state.ui.view === 'stats') renderStats();
  persist();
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
    { id: 'settings', label: 'Configurações', hint: 'Ctrl+,', run: () => setView('settings') },
    { id: 'explorer', label: 'Explorador de redações', hint: '', run: () => setView('explorer') },
    { id: 'themes', label: 'Temas ENEM', hint: '', run: () => setView('themes') },
    { id: 'stats', label: 'Estatísticas locais', hint: '', run: () => setView('stats') },
    { id: 'dashboard', label: 'Painel de métricas do servidor', hint: '', run: openDashboard },
    { id: 'panel', label: 'Alternar painel inferior', hint: 'Ctrl+J', run: togglePanel },
    { id: 'problems', label: 'Abrir painel de problemas', hint: '', run: () => openPanel('problems') },
    { id: 'metrics', label: 'Abrir métricas da última verificação', hint: '', run: () => openPanel('metrics') },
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
      [null],
      ['verify', 'Verificar com tutor', 'Ctrl+Enter'],
      ['export-txt', 'Exportar redação (.txt)', ''],
      ['export-json', 'Exportar dados (.json)', ''],
      [null],
      ['logout', 'Sair', '']
    ],
    edit: [
      ['chat', 'Abrir/fechar tutor', 'Ctrl+Shift+I'],
      ['lesson', 'Começar do zero', ''],
      ['palette', 'Paleta de comandos', 'Ctrl+Shift+P'],
      ['settings', 'Configurações', 'Ctrl+,']
    ],
    view: [
      ['explorer', 'Explorador', ''],
      ['themes', 'Temas ENEM', ''],
      ['stats', 'Estatísticas', ''],
      [null],
      ['panel', 'Alternar painel', 'Ctrl+J'],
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
        <tr><td>Verificar com tutor</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">Enter</span></td></tr>
        <tr><td>Abrir/fechar tutor</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">Shift</span> + <span class="shortcut-key">I</span></td></tr>
        <tr><td>Paleta de comandos</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">Shift</span> + <span class="shortcut-key">P</span></td></tr>
        <tr><td>Painel inferior</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">J</span></td></tr>
        <tr><td>Barra lateral</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">B</span></td></tr>
        <tr><td>Configurações</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">,</span></td></tr>
        <tr><td>Salvar</td><td><span class="shortcut-key">Ctrl</span> + <span class="shortcut-key">S</span></td></tr>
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
  const minimap = $('minimap');
  if (minimap) minimap.classList.toggle('hidden', !state.settings.minimap || !activeEssay());
  persist();
  toast(state.settings.minimap ? 'Minimapa ativado.' : 'Minimapa oculto.', 'info');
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
    updateLayoutButtons();
  });

  // Activity bar
  document.querySelectorAll('.activity-btn').forEach((button) => {
    button.addEventListener('click', () => {
      if (button.dataset.action === 'chat') toggleChat();
      else if (button.dataset.view) setView(button.dataset.view);
    });
  });

  // Layout: alternar painéis e redimensionar
  if ($('toggleExplorerBtn')) $('toggleExplorerBtn').addEventListener('click', toggleSidebar);
  if ($('toggleChatBtn')) $('toggleChatBtn').addEventListener('click', toggleChat);
  initResizer('sidebarResize', 'sidebar');
  initResizer('chatResize', 'chat');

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
  $('startFromZeroBtn').addEventListener('click', runLesson);
  $('emptyLessonBtn').addEventListener('click', runLesson);


  // Toolbar
  $('themeSelect').addEventListener('change', () => {
    const select = $('themeSelect');
    const value = select.value;
    let theme = { id: null, titulo: 'Tema livre ENEM' };
    if (value === '__free') {
      theme = { id: null, titulo: 'Tema livre ENEM' };
    } else if (value === '__current') {
      const essay = activeEssay();
      if (essay) theme = { id: essay.themeId, titulo: essay.theme };
    } else if (value) {
      const found = themes.find((t) => String(t.id) === String(value));
      if (found) theme = found;
    }
    applyTheme(theme);
  });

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
    const text = chip.dataset.suggestion;
    if (text === 'Quero começar do zero') runLesson();
    else sendChatMessage(text);
  });

  // Ghost hint
  $('ghostGoBtn').addEventListener('click', () => {
    const line = Number($('ghostHint').dataset.line) || 1;
    focusLine(line);
  });
  $('ghostAskBtn').addEventListener('click', () => {
    const message = $('ghostHint').dataset.message || '';
    openChat();
    const input = $('chatInput');
    input.value = message ? `Sobre "${message}", como posso melhorar?` : 'Como posso melhorar este trecho?';
    input.focus();
    input.dispatchEvent(new Event('input'));
  });

  // Painel inferior
  document.querySelectorAll('.panel-tab').forEach((tab) => {
    tab.addEventListener('click', () => openPanel(tab.dataset.panel));
  });
  $('togglePanelBtn').addEventListener('click', togglePanel);
  $('statusProblems').addEventListener('click', () => openPanel('problems'));
  $('statusScore').addEventListener('click', () => openPanel('metrics'));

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

  $('settingLiveAi').addEventListener('change', () => {
    state.settings.liveAi = $('settingLiveAi').checked;
    persist();
    if (state.settings.liveAi) {
      liveFailures = 0;
      toast('Verificação em tempo real ativada. A IA será consultada após pausas na digitação.', 'info', 5200);
      scheduleLiveAnalysis();
    } else {
      toast('Verificação em tempo real desativada. As dicas locais continuam.', 'info');
    }
  });

  $('settingAutosave').addEventListener('change', () => {
    state.settings.autosave = $('settingAutosave').checked;
    persist();
  });

  $('settingMinimap').addEventListener('change', () => {
    state.settings.minimap = $('settingMinimap').checked;
    applySettings();
    const minimap = $('minimap');
    if (minimap) minimap.classList.toggle('hidden', !state.settings.minimap || !activeEssay());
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

  // Atalhos globais
  document.addEventListener('keydown', (event) => {
    const mod = event.ctrlKey || event.metaKey;
    if (!mod) {
      if (event.key === 'Escape') {
        closeMenus();
        const modals = document.querySelectorAll('.modal-overlay');
        if (modals.length > 0) modals[modals.length - 1].remove();
      }
      return;
    }

    const key = event.key.toLowerCase();
    if (key === 'enter') {
      event.preventDefault();
      if ($('editorInput') === document.activeElement || state.ui.chatOpen) runVerify();
    } else if (key === 'n') {
      event.preventDefault();
      openNewEssayModal();
    } else if (key === 's') {
      event.preventDefault();
      persist();
      toast('Estado salvo neste dispositivo.', 'success', 2000);
    } else if (key === 'j') {
      event.preventDefault();
      togglePanel();
    } else if (key === 'b') {
      event.preventDefault();
      toggleSidebar();
    } else if (key === ',') {
      event.preventDefault();
      setView('settings');
    } else if (key === 'p' && event.shiftKey) {
      event.preventDefault();
      openPalette();
    } else if (key === 'i' && event.shiftKey) {
      event.preventDefault();
      toggleChat();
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
