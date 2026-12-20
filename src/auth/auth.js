import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';

const COOKIE_NAME = 'tutor_session';
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmailFormat(email) {
  return EMAIL_RE.test(String(email || '').trim().toLowerCase());
}

export function validateStrongPassword(password) {
  const pass = String(password || '');
  if (pass.length < 8) {
    return { valid: false, error: 'A senha deve ter pelo menos 8 caracteres.' };
  }
  if (!/[A-Z]/.test(pass)) {
    return { valid: false, error: 'A senha deve conter pelo menos 1 letra maiúscula.' };
  }
  if (!/[a-z]/.test(pass)) {
    return { valid: false, error: 'A senha deve conter pelo menos 1 letra minúscula.' };
  }
  if (!/[0-9]/.test(pass)) {
    return { valid: false, error: 'A senha deve conter pelo menos 1 número.' };
  }
  if (!/[^A-Za-z0-9]/.test(pass)) {
    return { valid: false, error: 'A senha deve conter pelo menos 1 caractere especial (ex.: !@#$%).' };
  }
  return { valid: true, error: null };
}

export function generateVerificationCode() {
  return String(randomInt(100000, 1000000));
}

const fallbackSecret = randomBytes(32).toString('hex');

export function getAuthSecret(config) {
  return config?.authSecret || process.env.AUTH_SECRET || fallbackSecret;
}

function getSecret(config) {
  return getAuthSecret(config);
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return timingSafeEqual(keyBuf, derivedBuf);
}

// Hash falso usado quando o usuário não existe, para manter o tempo de resposta
// semelhante ao de uma senha errada e evitar enumeração de contas por timing.
let dummyHashCache = null;
export function verifyPasswordDummy(password) {
  if (!dummyHashCache) {
    dummyHashCache = hashPassword(randomBytes(24).toString('hex'));
  }
  return verifyPassword(password, dummyHashCache);
}

export function signSessionToken(payload, config) {
  const data = {
    ...payload,
    exp: Date.now() + TOKEN_TTL_MS
  };
  const encoded = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
  const sig = createHmac('sha256', getSecret(config)).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token, config) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;

  const expectedSig = createHmac('sha256', getSecret(config)).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function extractTokenFromRequest(req) {
  const auth = req.headers?.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req.headers?.cookie);
  return cookies[COOKIE_NAME] || null;
}

export function setSessionCookie(res, token, config) {
  const isProd = config?.nodeEnv === 'production';
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(TOKEN_TTL_MS / 1000)}`
  ];
  if (isProd) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res, config = {}) {
  const isProd = config?.nodeEnv === 'production';
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (isProd) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function optionalAuth(config) {
  return (req, _res, next) => {
    const token = extractTokenFromRequest(req);
    const payload = verifySessionToken(token, config);
    if (payload) {
      req.user = payload;
    }
    next();
  };
}

export function requireAuth(config) {
  return (req, res, next) => {
    const token = extractTokenFromRequest(req);
    const payload = verifySessionToken(token, config);
    if (!payload) {
      return res.status(401).json({ error: 'Autenticação necessária. Faça login para continuar.' });
    }
    req.user = payload;
    return next();
  };
}
