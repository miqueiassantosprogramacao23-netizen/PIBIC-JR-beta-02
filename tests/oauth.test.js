import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, verify as cryptoVerify } from 'node:crypto';
import { getConfig, buildOAuthConfig } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import {
  OAuthError,
  buildOAuthState,
  createAppleClientSecret,
  exchangeOAuthCode,
  getOAuthProvidersStatus,
  verifyAppleIdToken,
  verifyOAuthState
} from '../src/auth/oauth.js';

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

function oauthConfig(env) {
  return getConfig({
    NODE_ENV: 'test',
    DB_ENGINE: 'sqlite',
    SQLITE_PATH: ':memory:',
    AUTH_SECRET: 'oauth-test-secret',
    ...env
  });
}

test('status OAuth e state assinado validam provedor, expiração e adulteração', () => {
  const config = oauthConfig({
    GOOGLE_CLIENT_ID: 'gid',
    GOOGLE_CLIENT_SECRET: 'gsecret'
  });
  const status = getOAuthProvidersStatus(config);
  assert.equal(status.google.configured, true);
  assert.equal(status.github.configured, false);
  assert.equal(status.apple.configured, false);

  const state = buildOAuthState(config, 'google');
  assert.equal(verifyOAuthState(config, 'google', state), true);
  assert.equal(verifyOAuthState(config, 'github', state), false);
  assert.equal(verifyOAuthState(config, 'google', `${state}x`), false);
  assert.equal(verifyOAuthState(config, 'google', 'invalido'), false);

  const appleConfigured = oauthConfig({
    APPLE_CLIENT_ID: 'com.exemplo.web',
    APPLE_TEAM_ID: 'TEAM123',
    APPLE_KEY_ID: 'KEY123',
    APPLE_PRIVATE_KEY: 'linha1\\nlinha2'
  });
  assert.equal(getOAuthProvidersStatus(appleConfigured).apple.configured, true);
});

test('createAppleClientSecret gera JWT ES256 válido para a Apple', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const secret = createAppleClientSecret(
    {
      clientId: 'com.exemplo.web',
      teamId: 'TEAM123',
      keyId: 'KEY123',
      privateKey: pem
    },
    { now: 1_700_000_000_000, ttlSeconds: 300 }
  );
  const [headerPart, payloadPart, signaturePart] = secret.split('.');
  const header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  assert.equal(header.alg, 'ES256');
  assert.equal(header.kid, 'KEY123');
  assert.equal(payload.iss, 'TEAM123');
  assert.equal(payload.sub, 'com.exemplo.web');
  assert.equal(payload.aud, 'https://appleid.apple.com');
  assert.equal(payload.exp - payload.iat, 300);
  const valid = cryptoVerify(
    'sha256',
    Buffer.from(`${headerPart}.${payloadPart}`),
    { key: publicKey, dsaEncoding: 'ieee-p1363' },
    Buffer.from(signaturePart, 'base64url')
  );
  assert.equal(valid, true);
});

test('verifyAppleIdToken valida assinatura RS256, emissor e audiência', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'apple-kid-1', alg: 'RS256', use: 'sig' };
  const appleConfig = { clientId: 'com.exemplo.web' };
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', kid: 'apple-kid-1', typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({
      iss: 'https://appleid.apple.com',
      aud: 'com.exemplo.web',
      sub: 'apple-user-1',
      email: 'apple@exemplo.com',
      email_verified: 'true',
      exp: now + 300
    })
  );
  const signature = sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url');
  const claims = await verifyAppleIdToken(`${header}.${payload}.${signature}`, appleConfig, { jwks: [jwk] });
  assert.equal(claims.sub, 'apple-user-1');
  assert.equal(claims.email, 'apple@exemplo.com');

  const wrongAudPayload = base64url(
    JSON.stringify({
      iss: 'https://appleid.apple.com',
      aud: 'outro.app',
      sub: 'apple-user-1',
      exp: now + 300
    })
  );
  const wrongSig = sign('RSA-SHA256', Buffer.from(`${header}.${wrongAudPayload}`), privateKey).toString('base64url');
  await assert.rejects(
    () => verifyAppleIdToken(`${header}.${wrongAudPayload}.${wrongSig}`, appleConfig, { jwks: [jwk] }),
    (error) => error instanceof OAuthError && error.code === 'provider_invalid_token'
  );
});

test('exchangeOAuthCode busca perfil do Google com token + userinfo', async () => {
  const config = oauthConfig({
    GOOGLE_CLIENT_ID: 'gid',
    GOOGLE_CLIENT_SECRET: 'gsecret'
  });
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'google-token' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (String(url).includes('openidconnect.googleapis.com')) {
      return new Response(
        JSON.stringify({
          sub: 'google-sub-1',
          email: 'Ana@Exemplo.com',
          email_verified: true,
          name: 'Ana Google',
          picture: 'https://exemplo.com/ana.png'
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`URL inesperada: ${url}`);
  };
  const profile = await exchangeOAuthCode('google', {
    config,
    code: 'codigo-google',
    redirectUri: 'http://localhost/api/auth/oauth/google/callback',
    fetchImpl: mockFetch
  });
  assert.equal(profile.provider, 'google');
  assert.equal(profile.providerUserId, 'google-sub-1');
  assert.equal(profile.email, 'ana@exemplo.com');
  assert.equal(profile.emailVerified, true);
  assert.equal(profile.displayName, 'Ana Google');
  assert.ok(calls.some((call) => call.url.includes('openidconnect.googleapis.com')));
  assert.match(String(calls.find((c) => c.url.includes('oauth2.googleapis.com')).init.body), /code=codigo-google/);
});

test('exchangeOAuthCode do GitHub usa e-mail verificado e rejeita e-mail não verificado', async () => {
  const config = oauthConfig({
    GITHUB_CLIENT_ID: 'ghid',
    GITHUB_CLIENT_SECRET: 'ghsecret'
  });
  const makeFetch = (emails) => async (url) => {
    const target = String(url);
    if (target.includes('github.com/login/oauth/access_token')) {
      return new Response(JSON.stringify({ access_token: 'gh-token' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (target === 'https://api.github.com/user') {
      return new Response(
        JSON.stringify({ id: 42, login: 'ana-dev', name: 'Ana Dev', email: null, avatar_url: null }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (target === 'https://api.github.com/user/emails') {
      return new Response(JSON.stringify(emails), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    throw new Error(`URL inesperada: ${url}`);
  };

  const verifiedProfile = await exchangeOAuthCode('github', {
    config,
    code: 'gh-code',
    redirectUri: 'http://localhost/api/auth/oauth/github/callback',
    fetchImpl: makeFetch([
      { email: 'nao-verificado@exemplo.com', primary: true, verified: false },
      { email: 'ana@exemplo.com', primary: false, verified: true }
    ])
  });
  assert.equal(verifiedProfile.providerUserId, '42');
  assert.equal(verifiedProfile.email, 'ana@exemplo.com');
  assert.equal(verifiedProfile.emailVerified, true);
  assert.equal(verifiedProfile.displayName, 'Ana Dev');

  const unverifiedProfile = await exchangeOAuthCode('github', {
    config,
    code: 'gh-code',
    redirectUri: 'http://localhost/api/auth/oauth/github/callback',
    fetchImpl: makeFetch([{ email: 'ana@exemplo.com', primary: true, verified: false }])
  });
  assert.equal(unverifiedProfile.emailVerified, false);
});

test('Fluxo OAuth Google completo: redireciona, cria conta, emite sessão e reutiliza no 2º login', async () => {
  const config = oauthConfig({
    GOOGLE_CLIENT_ID: 'gid',
    GOOGLE_CLIENT_SECRET: 'gsecret'
  });
  assert.equal(getOAuthProvidersStatus(config).google.configured, true);
  const app = createApp(config);
  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const originalFetch = globalThis.fetch;
  let googleSub = 'sub-google-1';
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    if (target.includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'token-ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (target.includes('openidconnect.googleapis.com')) {
      return new Response(
        JSON.stringify({
          sub: googleSub,
          email: 'carla@exemplo.com',
          email_verified: true,
          name: 'Carla Souza'
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return originalFetch(url, init);
  };

  try {
    const providersRes = await fetch(`${baseUrl}/api/auth/providers`);
    assert.equal(providersRes.status, 200);
    const providersJson = await providersRes.json();
    assert.equal(providersJson.providers.google.configured, true);
    assert.equal(providersJson.providers.github.configured, false);

    // 1. Início do login redireciona para o Google com state assinado
    const startRes = await fetch(`${baseUrl}/api/auth/oauth/google`, { redirect: 'manual' });
    assert.equal(startRes.status, 302);
    const authorizeUrl = new URL(startRes.headers.get('location'));
    assert.equal(authorizeUrl.hostname, 'accounts.google.com');
    assert.equal(authorizeUrl.searchParams.get('client_id'), 'gid');
    assert.equal(
      authorizeUrl.searchParams.get('redirect_uri'),
      `${baseUrl}/api/auth/oauth/google/callback`
    );
    const state = authorizeUrl.searchParams.get('state');
    assert.ok(state);

    // 2. Callback troca o code, cria usuário e define cookie de sessão
    const callbackRes = await fetch(
      `${baseUrl}/api/auth/oauth/google/callback?code=abc123&state=${encodeURIComponent(state)}`,
      { redirect: 'manual' }
    );
    assert.equal(callbackRes.status, 302);
    assert.equal(callbackRes.headers.get('location'), '/?auth=success');
    const cookie = callbackRes.headers.get('set-cookie');
    assert.match(cookie, /tutor_session=/);
    assert.match(cookie, /HttpOnly/i);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie.split(';')[0] }
    });
    assert.equal(meRes.status, 200);
    const me = await meRes.json();
    assert.equal(me.user.email, 'carla@exemplo.com');
    assert.equal(me.user.username, 'carla');
    assert.equal(me.user.displayName, 'Carla Souza');
    assert.equal(me.user.emailVerified, true);
    const createdId = me.user.id;

    // Conta OAuth não permite login por senha local
    const passwordLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'carla@exemplo.com', password: 'qualquer' })
    });
    assert.equal(passwordLogin.status, 401);

    // 3. Segundo login com o mesmo sub reutiliza a mesma conta
    const secondStart = await fetch(`${baseUrl}/api/auth/oauth/google`, { redirect: 'manual' });
    const secondState = new URL(secondStart.headers.get('location')).searchParams.get('state');
    const secondCallback = await fetch(
      `${baseUrl}/api/auth/oauth/google/callback?code=outro&state=${encodeURIComponent(secondState)}`,
      { redirect: 'manual' }
    );
    assert.equal(secondCallback.status, 302);
    const secondCookie = secondCallback.headers.get('set-cookie');
    const me2 = await (
      await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: secondCookie.split(';')[0] } })
    ).json();
    assert.equal(me2.user.id, createdId);

    // 4. State inválido não cria sessão
    const badState = await fetch(
      `${baseUrl}/api/auth/oauth/google/callback?code=abc&state=invalido`,
      { redirect: 'manual' }
    );
    assert.equal(badState.status, 302);
    assert.match(badState.headers.get('location'), /auth_error=invalid_state/);
    assert.equal(badState.headers.get('set-cookie'), null);

    // 5. Provedor sem configuração informa erro claro
    const githubStart = await fetch(`${baseUrl}/api/auth/oauth/github`, { redirect: 'manual' });
    assert.equal(githubStart.status, 302);
    assert.match(githubStart.headers.get('location'), /auth_error=provider_not_configured/);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise((resolve) => server.close(resolve));
    await app.locals.dbAdapter.close();
  }
});

test('OAuth vincula conta local existente por e-mail verificado e rejeita e-mail não verificado', async () => {
  const config = oauthConfig({
    GITHUB_CLIENT_ID: 'ghid',
    GITHUB_CLIENT_SECRET: 'ghsecret'
  });
  const app = createApp(config);
  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const originalFetch = globalThis.fetch;
  let verifiedEmail = true;
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    if (target.includes('github.com/login/oauth/access_token')) {
      return new Response(JSON.stringify({ access_token: 'gh-token' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (target === 'https://api.github.com/user') {
      return new Response(JSON.stringify({ id: 99, login: 'bia-gh', name: 'Bia' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (target === 'https://api.github.com/user/emails') {
      return new Response(
        JSON.stringify([{ email: 'bia@exemplo.com', primary: true, verified: verifiedEmail }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return originalFetch(url, init);
  };

  try {
    // Cria usuário local já existente com o mesmo e-mail.
    const existing = await app.locals.dbAdapter.repository.createUser({
      username: 'bia.local',
      email: 'bia@exemplo.com',
      passwordHash: 'x:y',
      displayName: 'Bia Local',
      emailVerified: true
    });

    const start = await fetch(`${baseUrl}/api/auth/oauth/github`, { redirect: 'manual' });
    const state = new URL(start.headers.get('location')).searchParams.get('state');

    verifiedEmail = false;
    const rejected = await fetch(
      `${baseUrl}/api/auth/oauth/github/callback?code=1&state=${encodeURIComponent(state)}`,
      { redirect: 'manual' }
    );
    assert.equal(rejected.status, 302);
    assert.match(rejected.headers.get('location'), /auth_error=email_unverified/);
    assert.equal(rejected.headers.get('set-cookie'), null);

    verifiedEmail = true;
    const linked = await fetch(
      `${baseUrl}/api/auth/oauth/github/callback?code=2&state=${encodeURIComponent(state)}`,
      { redirect: 'manual' }
    );
    assert.equal(linked.status, 302);
    const cookie = linked.headers.get('set-cookie');
    const me = await (
      await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie.split(';')[0] } })
    ).json();
    assert.equal(me.user.id, existing.id);
    assert.equal(me.user.username, 'bia.local');
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise((resolve) => server.close(resolve));
    await app.locals.dbAdapter.close();
  }
});

test('buildOAuthConfig lê variáveis de ambiente sem expor segredos no status', () => {
  const oauth = buildOAuthConfig({
    APP_URL: 'https://meu-app.onrender.com/',
    GOOGLE_CLIENT_ID: 'gid',
    GOOGLE_CLIENT_SECRET: 'gsecret',
    GITHUB_CLIENT_ID: 'ghid',
    GITHUB_CLIENT_SECRET: 'ghsecret',
    APPLE_CLIENT_ID: 'com.app.web',
    APPLE_CLIENT_SECRET: 'apple-secret'
  });
  assert.equal(oauth.baseUrl, 'https://meu-app.onrender.com');
  assert.equal(oauth.google.clientId, 'gid');
  assert.equal(oauth.github.clientSecret, 'ghsecret');
  assert.equal(oauth.apple.clientSecret, 'apple-secret');
  const status = getOAuthProvidersStatus({ oauth });
  assert.equal(JSON.stringify(status).includes('gsecret'), false);
  assert.equal(status.google.configured, true);
  assert.equal(status.github.configured, true);
  assert.equal(status.apple.configured, true);
});
