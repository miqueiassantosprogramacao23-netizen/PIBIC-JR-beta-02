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
