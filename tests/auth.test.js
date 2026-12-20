import test from 'node:test';
import assert from 'node:assert/strict';
import { getConfig } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  validateStrongPassword
} from '../src/auth/auth.js';

test('hashPassword e verifyPassword validam senha com salt e timingSafeEqual', () => {
  const hash = hashPassword('Segredo@123');
  assert.ok(hash.includes(':'));
  assert.equal(verifyPassword('Segredo@123', hash), true);
  assert.equal(verifyPassword('errada', hash), false);
});

test('validateStrongPassword exige 8+ chars, maiúscula, minúscula, número e símbolo', () => {
  assert.equal(validateStrongPassword('123456').valid, false);
  assert.equal(validateStrongPassword('abcdefgh').valid, false);
  assert.equal(validateStrongPassword('Abcdefgh').valid, false);
  assert.equal(validateStrongPassword('Abcdefg1').valid, false);
  assert.equal(validateStrongPassword('Abcdef1!').valid, true);
});

test('signSessionToken e verifySessionToken assinam e validam token HMAC', () => {
  const config = { authSecret: 'chave-teste-segura' };
  const token = signSessionToken({ userId: 'u1', username: 'ana', role: 'student' }, config);
  const payload = verifySessionToken(token, config);
  assert.equal(payload.userId, 'u1');
  assert.equal(payload.username, 'ana');
  assert.equal(verifySessionToken(`${token}tampered`, config), null);
});

test('Fluxo completo: register -> verify-email -> login -> recovery -> metrics protegido', async () => {
  const config = getConfig({
    NODE_ENV: 'test',
    DB_ENGINE: 'sqlite',
    SQLITE_PATH: ':memory:',
    AUTH_SECRET: 'test-secret-123'
  });

  const app = createApp(config);
  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Métricas devem exigir autenticação
    const unauthMetrics = await fetch(`${baseUrl}/api/metrics/dashboard`);
    assert.equal(unauthMetrics.status, 401);

    // 2. Registro com senha fraca deve falhar
    const weakRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'ana.2026',
        email: 'ana@example.com',
        password: '123',
        displayName: 'Ana'
      })
    });
    assert.equal(weakRes.status, 400);

    // 3. Registro válido exige verificação de e-mail
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'ana.2026',
        email: 'ana@example.com',
        password: 'Password1!',
        displayName: 'Ana',
        level: 'iniciante'
      })
    });
    assert.equal(regRes.status, 201);
    const regJson = await regRes.json();
    assert.equal(regJson.requiresVerification, true);
    assert.ok(regJson.devCode);

    // 4. Login antes de verificar e-mail deve retornar 403
    const blockedLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ana.2026', password: 'Password1!' })
    });
    assert.equal(blockedLogin.status, 403);

    // 5. Verificação de e-mail libera sessão
    const verifyRes = await fetch(`${baseUrl}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ana@example.com', code: regJson.devCode })
    });
    assert.equal(verifyRes.status, 200);
    const regCookie = verifyRes.headers.get('set-cookie');
    assert.ok(regCookie && regCookie.includes('tutor_session='));

    // 6. Métricas autenticadas funcionam
    const authMetrics = await fetch(`${baseUrl}/api/metrics/dashboard`, {
      headers: { Cookie: regCookie.split(';')[0] }
    });
    assert.equal(authMetrics.status, 200);

    // 7. Recuperação de senha
    const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ana@example.com' })
    });
    assert.equal(forgotRes.status, 200);
    const forgotJson = await forgotRes.json();
    assert.ok(forgotJson.devCode);

    const resetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'ana@example.com',
        code: forgotJson.devCode,
        newPassword: 'NewPassword2@'
      })
    });
    assert.equal(resetRes.status, 200);

    const newLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ana@example.com', password: 'NewPassword2@' })
    });
    assert.equal(newLoginRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await app.locals.dbAdapter.close();
  }
});

function postJson(baseUrl, path, body, headers = {}) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body)
  });
}

test('Logout limpa o cookie e permite entrar novamente com usuário ou e-mail', async () => {
  const config = getConfig({
    NODE_ENV: 'development',
    DB_ENGINE: 'sqlite',
    SQLITE_PATH: ':memory:',
    AUTH_SECRET: 'logout-test-secret'
  });
  const app = createApp(config);
  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const reg = await postJson(baseUrl, '/api/auth/register', {
      username: 'joao.login',
      email: 'joao.login@example.com',
      password: 'Password1!',
      displayName: 'João'
    });
    assert.equal(reg.status, 201);
    const regJson = await reg.json();

    const verify = await postJson(baseUrl, '/api/auth/verify-email', {
      email: 'joao.login@example.com',
      code: regJson.devCode
    });
    assert.equal(verify.status, 200);
    const sessionCookie = verify.headers.get('set-cookie');
    assert.ok(sessionCookie);

    const me = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: sessionCookie.split(';')[0] }
    });
    assert.equal(me.status, 200);

    const logout = await postJson(
      baseUrl,
      '/api/auth/logout',
      {},
      { Cookie: sessionCookie.split(';')[0] }
    );
    assert.equal(logout.status, 200);
    assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);

    const loginByUser = await postJson(baseUrl, '/api/auth/login', {
      username: 'joao.login',
      password: 'Password1!'
    });
    assert.equal(loginByUser.status, 200);
    assert.equal((await loginByUser.json()).user.username, 'joao.login');

    const loginByEmail = await postJson(baseUrl, '/api/auth/login', {
      username: 'JOAO.LOGIN@example.com',
      password: 'Password1!'
    });
    assert.equal(loginByEmail.status, 200);
    assert.equal((await loginByEmail.json()).user.email, 'joao.login@example.com');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await app.locals.dbAdapter.close();
  }
});

test('Em produção sem provedor de e-mail, cadastro/reenvio/recuperação retornam 503 claro', async () => {
  const config = getConfig({
    NODE_ENV: 'production',
    DB_ENGINE: 'sqlite',
    SQLITE_PATH: ':memory:',
    AUTH_SECRET: 'prod-sem-email'
  });
  const app = createApp(config);
  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const reg = await postJson(baseUrl, '/api/auth/register', {
      username: 'sem.mail',
      email: 'sem.mail@example.com',
      password: 'Password1!'
    });
    assert.equal(reg.status, 503);
    const regJson = await reg.json();
    assert.equal(regJson.code, 'EMAIL_NOT_CONFIGURED');

    const resend = await postJson(baseUrl, '/api/auth/resend-verification', {
      email: 'sem.mail@example.com'
    });
    assert.equal(resend.status, 503);

    const forgot = await postJson(baseUrl, '/api/auth/forgot-password', {
      email: 'sem.mail@example.com'
    });
    assert.equal(forgot.status, 503);

    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(health.email.configured, false);
    assert.equal(health.email.provider, null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await app.locals.dbAdapter.close();
  }
});

test('Em produção com Resend: código chega por e-mail, verifica conta, recupera senha e cookie é Secure', async () => {
  const config = getConfig({
    NODE_ENV: 'production',
    DB_ENGINE: 'sqlite',
    SQLITE_PATH: ':memory:',
    AUTH_SECRET: 'prod-com-email',
    RESEND_API_KEY: 're_test',
    EMAIL_FROM: 'Tutor ENEM <no-reply@exemplo.com>'
  });
  const app = createApp(config);
  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const originalFetch = globalThis.fetch;
  const sentEmails = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('api.resend.com')) {
      sentEmails.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ id: `email_${sentEmails.length}` }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return originalFetch(url, init);
  };
  try {
    const reg = await postJson(baseUrl, '/api/auth/register', {
      username: 'bia.2026',
      email: 'bia@example.com',
      password: 'Password1!',
      displayName: 'Bia'
    });
    assert.equal(reg.status, 201);
    const regJson = await reg.json();
    assert.equal(regJson.requiresVerification, true);
    assert.equal(regJson.emailSent, true);
    assert.equal(regJson.devCode, undefined);
    assert.equal(sentEmails.length, 1);
    assert.deepEqual(sentEmails[0].body.to, ['bia@example.com']);
    const verifyCode = sentEmails[0].body.text.match(/Seu código de verificação é: (\d{6})/)[1];

    const blocked = await postJson(baseUrl, '/api/auth/login', {
      username: 'bia@example.com',
      password: 'Password1!'
    });
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).code, 'EMAIL_NOT_VERIFIED');

    const verify = await postJson(baseUrl, '/api/auth/verify-email', {
      email: 'bia@example.com',
      code: verifyCode
    });
    assert.equal(verify.status, 200);
    const cookie = verify.headers.get('set-cookie');
    assert.match(cookie, /tutor_session=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Secure/i);

    const forgot = await postJson(baseUrl, '/api/auth/forgot-password', {
      email: 'bia@example.com'
    });
    assert.equal(forgot.status, 200);
    const forgotJson = await forgot.json();
    assert.equal(forgotJson.emailSent, true);
    assert.equal(sentEmails.length, 2);
    assert.deepEqual(sentEmails[1].body.to, ['bia@example.com']);
    const resetCode = sentEmails[1].body.text.match(/redefinir a senha é: (\d{6})/)[1];

    const reset = await postJson(baseUrl, '/api/auth/reset-password', {
      email: 'bia@example.com',
      code: resetCode,
      newPassword: 'NewPassword2@'
    });
    assert.equal(reset.status, 200);

    const loginOld = await postJson(baseUrl, '/api/auth/login', {
      username: 'bia@example.com',
      password: 'Password1!'
    });
    assert.equal(loginOld.status, 401);

    const loginNew = await postJson(baseUrl, '/api/auth/login', {
      username: 'bia@example.com',
      password: 'NewPassword2@'
    });
    assert.equal(loginNew.status, 200);

    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(health.email.configured, true);
    assert.equal(health.email.provider, 'resend');
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise((resolve) => server.close(resolve));
    await app.locals.dbAdapter.close();
  }
});

test('Proteções de login: lockout após 5 erros, limite de código, cooldown de reenvio e rollback se e-mail falhar', async () => {
  const config = getConfig({
    NODE_ENV: 'production',
    DB_ENGINE: 'sqlite',
    SQLITE_PATH: ':memory:',
    AUTH_SECRET: 'prod-protecoes',
    RESEND_API_KEY: 're_test',
    EMAIL_FROM: 'Tutor ENEM <no-reply@exemplo.com>'
  });
  const app = createApp(config);
  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const originalFetch = globalThis.fetch;
  const sentEmails = [];
  let failNext = false;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('api.resend.com')) {
      if (failNext) {
        return new Response(JSON.stringify({ message: 'Service unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      sentEmails.push({ body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ id: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return originalFetch(url, init);
  };
  try {
    // 1. Falha no envio não deixa conta órfã
    failNext = true;
    const failedReg = await postJson(baseUrl, '/api/auth/register', {
      username: 'carlos',
      email: 'carlos@example.com',
      password: 'Password1!'
    });
    assert.equal(failedReg.status, 502);
    assert.equal((await failedReg.json()).code, 'EMAIL_SEND_FAILED');
    failNext = false;
    const retryReg = await postJson(baseUrl, '/api/auth/register', {
      username: 'carlos',
      email: 'carlos@example.com',
      password: 'Password1!'
    });
    assert.equal(retryReg.status, 201);
    assert.equal(sentEmails.length, 1);

    // 2. Reenvio imediato respeita cooldown de 60s
    const resendNow = await postJson(baseUrl, '/api/auth/resend-verification', {
      email: 'carlos@example.com'
    });
    assert.equal(resendNow.status, 429);
    const resendJson = await resendNow.json();
    assert.equal(resendJson.code, 'RESEND_COOLDOWN');
    assert.ok(resendJson.retryAfterSeconds > 0);

    // 3. Verifica corretamente (usando o código do e-mail) e testa lockout de senha
    const verifyCode = sentEmails[0].body.text.match(/Seu código de verificação é: (\d{6})/)[1];
    const verify = await postJson(baseUrl, '/api/auth/verify-email', {
      email: 'carlos@example.com',
      code: verifyCode
    });
    assert.equal(verify.status, 200);

    for (let i = 0; i < 5; i += 1) {
      const wrongLogin = await postJson(baseUrl, '/api/auth/login', {
        username: 'carlos',
        password: 'Errada1!'
      });
      assert.equal(wrongLogin.status, 401);
    }
    const lockedLogin = await postJson(baseUrl, '/api/auth/login', {
      username: 'carlos',
      password: 'Password1!'
    });
    assert.equal(lockedLogin.status, 429);
    assert.equal((await lockedLogin.json()).code, 'LOGIN_LOCKED');

    // 4. Código de verificação errado 5x bloqueia tentativas (outra conta)
    const dianaReg = await postJson(baseUrl, '/api/auth/register', {
      username: 'diana',
      email: 'diana@example.com',
      password: 'Password1!'
    });
    assert.equal(dianaReg.status, 201);
    for (let i = 0; i < 5; i += 1) {
      const wrong = await postJson(baseUrl, '/api/auth/verify-email', {
        email: 'diana@example.com',
        code: '000000'
      });
      assert.equal(wrong.status, 400);
    }
    const lockedVerify = await postJson(baseUrl, '/api/auth/verify-email', {
      email: 'diana@example.com',
      code: '000000'
    });
    assert.equal(lockedVerify.status, 429);
    assert.equal((await lockedVerify.json()).code, 'VERIFY_LOCKED');
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise((resolve) => server.close(resolve));
    await app.locals.dbAdapter.close();
  }
});
