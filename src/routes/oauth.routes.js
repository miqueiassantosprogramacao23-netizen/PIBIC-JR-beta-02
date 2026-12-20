import express, { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { hashPassword, setSessionCookie, signSessionToken } from '../auth/auth.js';
import {
  OAuthError,
  buildAuthorizeUrl,
  buildOAuthState,
  exchangeOAuthCode,
  getOAuthRedirectUri,
  isOAuthProvider,
  isOAuthProviderConfigured,
  verifyOAuthState
} from '../auth/oauth.js';

function redirectWithError(res, code, provider) {
  const params = new URLSearchParams();
  params.set('auth_error', code || 'oauth_failed');
  if (provider) params.set('provider', provider);
  return res.redirect(302, `/?${params.toString()}`);
}

function slugifyUsername(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '.')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 24);
}

async function uniqueUsername(repository, profile) {
  const raw = profile.email ? profile.email.split('@')[0] : profile.displayName;
  let base = slugifyUsername(raw || profile.displayName);
  if (base.length < 3) base = `${profile.provider}.user`;
  let candidate = base;
  for (let suffix = 2; suffix < 100; suffix += 1) {
    if (!(await repository.findUserByUsername(candidate))) return candidate;
    candidate = `${base}-${suffix}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export async function resolveOAuthUser({ repository, profile }) {
  const existingLink = await repository.findOAuthAccount(profile.provider, profile.providerUserId);
  if (existingLink) {
    const linkedUser = await repository.findUserById(existingLink.userId);
    if (linkedUser) return linkedUser;
  }

  if (!profile.email) {
    throw new OAuthError(
      'O provedor não forneceu um e-mail para criar sua conta.',
      'email_missing',
      400
    );
  }
  if (!profile.emailVerified) {
    throw new OAuthError(
      'Seu e-mail neste provedor ainda não foi verificado. Verifique-o no provedor e tente novamente.',
      'email_unverified',
      400
    );
  }

  let user = await repository.findUserByEmail(profile.email);
  if (user) {
    if (!user.emailVerified && typeof repository.markEmailVerified === 'function') {
      await repository.markEmailVerified(user.id);
    }
  } else {
    const username = await uniqueUsername(repository, profile);
    // Contas OAuth não usam senha local; o hash aleatório impede login por senha.
    const unusablePassword = `${randomBytes(32).toString('hex')}A1!`;
    user = await repository.createUser({
      username,
      email: profile.email,
      passwordHash: hashPassword(unusablePassword),
      displayName: String(profile.displayName || username).trim().slice(0, 80) || username,
      level: 'iniciante',
      emailVerified: true
    });
  }

  await repository.createOAuthAccount({
    provider: profile.provider,
    providerUserId: profile.providerUserId,
    userId: user.id,
    email: profile.email
  });
  return user;
}

export function createOAuthRouter({ config, repository }) {
  const router = Router();
  router.use(express.urlencoded({ extended: false, limit: '64kb' }));

  const callbackHandler = async (req, res) => {
    const provider = String(req.params.provider || '').toLowerCase();
    const source = { ...(req.query || {}), ...(req.body || {}) };

    if (source.error) {
      const code = source.error === 'access_denied' ? 'access_denied' : 'provider_denied';
      return redirectWithError(res, code, provider);
    }
    if (!isOAuthProvider(provider)) {
      return redirectWithError(res, 'provider_invalid', provider);
    }
    if (!isOAuthProviderConfigured(config, provider)) {
      return redirectWithError(res, 'provider_not_configured', provider);
    }
    const code = String(source.code || '').trim();
    const state = String(source.state || '');
    if (!code) return redirectWithError(res, 'missing_code', provider);
    if (!verifyOAuthState(config, provider, state)) {
      return redirectWithError(res, 'invalid_state', provider);
    }

    try {
      const redirectUri = getOAuthRedirectUri(config, req, provider);
      const profile = await exchangeOAuthCode(provider, {
        config,
        code,
        redirectUri,
        appleUser: source.user || null
      });
      const user = await resolveOAuthUser({ repository, profile });
      const token = signSessionToken(
        { userId: user.id, username: user.username, role: user.role },
        config
      );
      setSessionCookie(res, token, config);
      return res.redirect(302, '/?auth=success');
    } catch (error) {
      console.error(
        `[oauth] Falha no callback ${provider}:`,
        error instanceof OAuthError ? `${error.code}: ${error.message}` : error.message
      );
      return redirectWithError(res, error instanceof OAuthError ? error.code : 'oauth_failed', provider);
    }
  };

  router.get('/:provider/callback', callbackHandler);
  router.post('/:provider/callback', callbackHandler);

  router.get('/:provider', (req, res) => {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!isOAuthProvider(provider)) {
      return redirectWithError(res, 'provider_invalid', provider);
    }
    if (!isOAuthProviderConfigured(config, provider)) {
      return redirectWithError(res, 'provider_not_configured', provider);
    }
    try {
      const redirectUri = getOAuthRedirectUri(config, req, provider);
      const state = buildOAuthState(config, provider);
      const authorizeUrl = buildAuthorizeUrl(provider, { config, redirectUri, state });
      return res.redirect(302, authorizeUrl);
    } catch (error) {
      console.error(`[oauth] Falha ao iniciar ${provider}:`, error.message);
      return redirectWithError(res, error instanceof OAuthError ? error.code : 'oauth_failed', provider);
    }
  });

  return router;
}
