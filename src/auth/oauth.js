import {
  createHmac,
  createPublicKey,
  randomBytes,
  sign as signPayload,
  timingSafeEqual,
  verify as verifySignature
} from 'node:crypto';
import { getAuthSecret } from './auth.js';

export const OAUTH_PROVIDERS = ['google', 'github', 'apple'];
export const OAUTH_PROVIDER_LABELS = {
  google: 'Google',
  github: 'GitHub',
  apple: 'Apple'
};

const STATE_TTL_MS = 10 * 60 * 1000;
const APPLE_JWKS_URL = 'https://appleid.apple.com/auth/keys';
let appleJwksCache = { keys: null, fetchedAt: 0 };

export class OAuthError extends Error {
  constructor(message, code = 'oauth_failed', status = 400) {
    super(message);
    this.name = 'OAuthError';
    this.code = code;
    this.status = status;
  }
}

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function isOAuthProvider(provider) {
  return OAUTH_PROVIDERS.includes(String(provider || '').toLowerCase());
}

export function isOAuthProviderConfigured(config, provider) {
  const oauth = config?.oauth || {};
  if (provider === 'google') {
    return Boolean(oauth.google?.clientId && oauth.google?.clientSecret);
  }
  if (provider === 'github') {
    return Boolean(oauth.github?.clientId && oauth.github?.clientSecret);
  }
  if (provider === 'apple') {
    const apple = oauth.apple || {};
    const hasDirectSecret = Boolean(apple.clientSecret);
    const canGenerateSecret = Boolean(apple.teamId && apple.keyId && apple.privateKey);
    return Boolean(apple.clientId && (hasDirectSecret || canGenerateSecret));
  }
  return false;
}

export function getOAuthProvidersStatus(config) {
  const result = {};
  for (const provider of OAUTH_PROVIDERS) {
    result[provider] = {
      id: provider,
      label: OAUTH_PROVIDER_LABELS[provider],
      configured: isOAuthProviderConfigured(config, provider)
    };
  }
  return result;
}

export function buildOAuthState(config, provider) {
  const payload = base64url(
    JSON.stringify({
      p: provider,
      n: randomBytes(18).toString('hex'),
      exp: Date.now() + STATE_TTL_MS
    })
  );
  const signature = createHmac('sha256', getAuthSecret(config)).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

export function verifyOAuthState(config, provider, state) {
  if (!state || typeof state !== 'string') return false;
  const [payload, signature] = state.split('.');
  if (!payload || !signature) return false;
  const expected = createHmac('sha256', getAuthSecret(config)).update(payload).digest('base64url');
  if (!safeEqual(signature, expected)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.p === provider && typeof data.exp === 'number' && Date.now() <= data.exp;
  } catch {
    return false;
  }
}

export function getOAuthRedirectUri(config, req, provider) {
  const configuredBase = String(config?.oauth?.baseUrl || '').replace(/\/+$/, '');
  const base = configuredBase || `${req.protocol}://${req.get('host')}`;
  return `${base}/api/auth/oauth/${provider}/callback`;
}

export function createAppleClientSecret(appleConfig, { now = Date.now(), ttlSeconds = 300 } = {}) {
  if (appleConfig?.clientSecret) return appleConfig.clientSecret;
  const { clientId, teamId, keyId, privateKey } = appleConfig || {};
  if (!clientId || !teamId || !keyId || !privateKey) {
    throw new OAuthError('Login com Apple não está configurado neste servidor.', 'provider_not_configured', 503);
  }
  const nowSeconds = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({
      iss: teamId,
      iat: nowSeconds,
      exp: nowSeconds + ttlSeconds,
      aud: 'https://appleid.apple.com',
      sub: clientId
    })
  );
  const input = `${header}.${payload}`;
  const signature = signPayload('sha256', Buffer.from(input), {
    key: privateKey.replace(/\\n/g, '\n'),
    dsaEncoding: 'ieee-p1363'
  }).toString('base64url');
  return `${input}.${signature}`;
}

export function buildAuthorizeUrl(provider, { config, redirectUri, state }) {
  const oauth = config?.oauth || {};
  if (provider === 'google') {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', oauth.google.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    url.searchParams.set('prompt', 'select_account');
    return url.toString();
  }
  if (provider === 'github') {
    const url = new URL('https://github.com/login/oauth/authorize');
    url.searchParams.set('client_id', oauth.github.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('scope', 'read:user user:email');
    url.searchParams.set('state', state);
    return url.toString();
  }
  if (provider === 'apple') {
    const url = new URL('https://appleid.apple.com/auth/authorize');
    url.searchParams.set('client_id', oauth.apple.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('response_mode', 'form_post');
    url.searchParams.set('scope', 'name email');
    url.searchParams.set('state', state);
    return url.toString();
  }
  throw new OAuthError('Provedor de login social inválido.', 'provider_invalid', 400);
}

async function postForm(fetchImpl, url, params, headers = {}) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        ...headers
      },
      body: new URLSearchParams(params).toString()
    });
  } catch (error) {
    throw new OAuthError(`Falha de conexão com o provedor OAuth: ${error.message}`, 'provider_unreachable', 502);
  }
  const raw = await response.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  if (!response.ok || data?.error) {
    const detail = data?.error_description || data?.error || `HTTP ${response.status}`;
    throw new OAuthError(`Provedor OAuth recusou a requisição: ${detail}`, 'provider_rejected', 502);
  }
  return data || {};
}

async function getJson(fetchImpl, url, headers = {}) {
  let response;
  try {
    response = await fetchImpl(url, { headers: { Accept: 'application/json', ...headers } });
  } catch (error) {
    throw new OAuthError(`Falha de conexão com o provedor OAuth: ${error.message}`, 'provider_unreachable', 502);
  }
  const raw = await response.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    throw new OAuthError(`Provedor OAuth retornou erro HTTP ${response.status}.`, 'provider_rejected', 502);
  }
  return data;
}

export async function verifyAppleIdToken(idToken, appleConfig, { fetchImpl = globalThis.fetch, jwks } = {}) {
  if (!idToken || typeof idToken !== 'string') {
    throw new OAuthError('Apple não retornou um id_token válido.', 'provider_invalid_token', 400);
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new OAuthError('id_token da Apple malformado.', 'provider_invalid_token', 400);
  }
  const [headerPart, payloadPart, signaturePart] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  } catch {
    throw new OAuthError('id_token da Apple inválido.', 'provider_invalid_token', 400);
  }
  if (header.alg !== 'RS256' || !header.kid) {
    throw new OAuthError('Algoritmo do id_token da Apple não suportado.', 'provider_invalid_token', 400);
  }

  let keys = jwks;
  if (!keys) {
    const cacheFresh = appleJwksCache.keys && Date.now() - appleJwksCache.fetchedAt < 60 * 60 * 1000;
    if (cacheFresh) {
      keys = appleJwksCache.keys;
    } else {
      const data = await getJson(fetchImpl, APPLE_JWKS_URL);
      keys = Array.isArray(data?.keys) ? data.keys : [];
      appleJwksCache = { keys, fetchedAt: Date.now() };
    }
  }
  const jwk = keys.find((key) => key.kid === header.kid);
  if (!jwk) {
    throw new OAuthError('Chave pública da Apple não encontrada.', 'provider_invalid_token', 400);
  }

  let valid = false;
  try {
    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
    valid = verifySignature(
      'RSA-SHA256',
      Buffer.from(`${headerPart}.${payloadPart}`),
      publicKey,
      Buffer.from(signaturePart, 'base64url')
    );
  } catch {
    valid = false;
  }
  if (!valid) {
    throw new OAuthError('Assinatura do id_token da Apple inválida.', 'provider_invalid_token', 400);
  }

  const expectedAudience = appleConfig?.clientId;
  const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (payload.iss !== 'https://appleid.apple.com' || !audience.includes(expectedAudience)) {
    throw new OAuthError('Emissor ou audiência do id_token da Apple inválidos.', 'provider_invalid_token', 400);
  }
  if (typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now()) {
    throw new OAuthError('id_token da Apple expirado.', 'provider_invalid_token', 400);
  }
  return payload;
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

async function fetchGoogleProfile({ config, code, redirectUri, fetchImpl }) {
  const google = config.oauth.google;
  const token = await postForm(fetchImpl, 'https://oauth2.googleapis.com/token', {
    code,
    client_id: google.clientId,
    client_secret: google.clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code'
  });
  if (!token.access_token) {
    throw new OAuthError('Google não retornou access_token.', 'provider_invalid_token', 502);
  }
  const info = await getJson(fetchImpl, 'https://openidconnect.googleapis.com/v1/userinfo', {
    Authorization: `Bearer ${token.access_token}`
  });
  const email = normalizeEmail(info.email);
  return {
    provider: 'google',
    providerUserId: String(info.sub || ''),
    email,
    emailVerified: info.email_verified === true || info.email_verified === 'true',
    displayName: String(info.name || info.given_name || email.split('@')[0] || 'Usuário Google').trim(),
    avatarUrl: info.picture || null
  };
}

async function fetchGithubProfile({ config, code, redirectUri, fetchImpl }) {
  const github = config.oauth.github;
  const token = await postForm(
    fetchImpl,
    'https://github.com/login/oauth/access_token',
    {
      code,
      client_id: github.clientId,
      client_secret: github.clientSecret,
      redirect_uri: redirectUri
    },
    { Accept: 'application/json' }
  );
  if (!token.access_token) {
    throw new OAuthError('GitHub não retornou access_token.', 'provider_invalid_token', 502);
  }
  const headers = {
    Authorization: `Bearer ${token.access_token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'tutor-socratico-enem',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  const user = await getJson(fetchImpl, 'https://api.github.com/user', headers);
  let emails = [];
  try {
    const list = await getJson(fetchImpl, 'https://api.github.com/user/emails', headers);
    if (Array.isArray(list)) emails = list;
  } catch {
    emails = [];
  }
  const verified = emails.filter((item) => item && item.verified && item.email);
  const verifiedPrimary = verified.find((item) => item.primary) || verified[0] || null;
  const primaryEmail =
    emails.find((item) => item && item.primary && item.email) || emails.find((item) => item && item.email) || null;
  const fallbackEmail = normalizeEmail(user.email);
  const email = normalizeEmail(verifiedPrimary?.email || primaryEmail?.email || fallbackEmail);
  return {
    provider: 'github',
    providerUserId: String(user.id || ''),
    email,
    // Só aceitamos o e-mail do GitHub como verificado quando ele aparece como verified na API.
    emailVerified: Boolean(verifiedPrimary?.verified),
    displayName: String(user.name || user.login || email.split('@')[0] || 'Usuário GitHub').trim(),
    avatarUrl: user.avatar_url || null
  };
}

async function fetchAppleProfile({ config, code, redirectUri, fetchImpl, appleUser, jwks }) {
  const apple = config.oauth.apple;
  const clientSecret = createAppleClientSecret(apple);
  const token = await postForm(fetchImpl, 'https://appleid.apple.com/auth/token', {
    code,
    client_id: apple.clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code'
  });
  const claims = await verifyAppleIdToken(token.id_token, apple, { fetchImpl, jwks });
  let name = '';
  if (appleUser) {
    try {
      const parsed = typeof appleUser === 'string' ? JSON.parse(appleUser) : appleUser;
      const part = parsed?.name || {};
      name = [part.firstName, part.lastName].filter(Boolean).join(' ').trim();
    } catch {
      name = '';
    }
  }
  const email = normalizeEmail(claims.email);
  return {
    provider: 'apple',
    providerUserId: String(claims.sub || ''),
    email,
    emailVerified: claims.email_verified === true || claims.email_verified === 'true',
    displayName: String(name || claims.name || email.split('@')[0] || 'Usuário Apple').trim(),
    avatarUrl: null
  };
}

export async function exchangeOAuthCode(
  provider,
  { config, code, redirectUri, appleUser = null, fetchImpl = globalThis.fetch, jwks }
) {
  if (!isOAuthProvider(provider)) {
    throw new OAuthError('Provedor de login social inválido.', 'provider_invalid', 400);
  }
  if (!isOAuthProviderConfigured(config, provider)) {
    throw new OAuthError('Login social não está configurado neste servidor.', 'provider_not_configured', 503);
  }
  let profile;
  if (provider === 'google') {
    profile = await fetchGoogleProfile({ config, code, redirectUri, fetchImpl });
  } else if (provider === 'github') {
    profile = await fetchGithubProfile({ config, code, redirectUri, fetchImpl });
  } else {
    profile = await fetchAppleProfile({ config, code, redirectUri, fetchImpl, appleUser, jwks });
  }
  if (!profile.providerUserId) {
    throw new OAuthError('O provedor não retornou um identificador de usuário.', 'provider_invalid_profile', 502);
  }
  return profile;
}
