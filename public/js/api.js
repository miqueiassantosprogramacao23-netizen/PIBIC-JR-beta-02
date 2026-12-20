async function fetchJson(url, options = {}) {
  let response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    throw new Error(`Sem conexão com o servidor (${error.message}).`);
  }

  let data = null;
  const raw = await response.text();
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const message = data?.error || data?.reason || `Erro HTTP ${response.status}.`;
    const error = new Error(message);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

const jsonHeaders = { 'Content-Type': 'application/json' };

export const api = {
  health: () => fetchJson('/api/health'),
  me: () => fetchJson('/api/auth/me'),
  authProviders: () => fetchJson('/api/auth/providers'),
  login: (payload) =>
    fetchJson('/api/auth/login', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload)
    }),
  register: (payload) =>
    fetchJson('/api/auth/register', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload)
    }),
  logout: () =>
    fetchJson('/api/auth/logout', {
      method: 'POST',
      headers: jsonHeaders
    }),
  verifyEmail: (payload) =>
    fetchJson('/api/auth/verify-email', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload)
    }),
  resendVerification: (payload) =>
    fetchJson('/api/auth/resend-verification', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload)
    }),
  forgotPassword: (payload) =>
    fetchJson('/api/auth/forgot-password', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload)
    }),
  resetPassword: (payload) =>
    fetchJson('/api/auth/reset-password', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload)
    }),
  themes: () => fetchJson('/api/knowledge/temas'),
  connectives: () => fetchJson('/api/knowledge/conectivos'),
  matriz: () => fetchJson('/api/knowledge/matriz'),
  repertorios: () => fetchJson('/api/knowledge/repertorios'),
  dashboard: () => fetchJson('/api/metrics/dashboard'),
  coach: (payload) =>
    fetchJson('/api/tutor/coach', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload)
    }),
  analyze: (payload) =>
    fetchJson('/api/tutor/analyze', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload)
    }),
  testWebhook: () =>
    fetchJson('/api/metrics/test-webhook', {
      method: 'POST',
      headers: jsonHeaders
    })
};
