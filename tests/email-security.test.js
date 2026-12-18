import test from 'node:test';
import assert from 'node:assert/strict';
import { getConfig } from '../src/config/env.js';
import {
  getEmailProvider,
  getEmailStatus,
  isEmailConfigured,
  buildVerificationEmail,
  buildPasswordResetEmail,
  sendEmail,
  EmailDeliveryError
} from '../src/services/email.service.js';
import { createAttemptGuard, createCooldownStore } from '../src/auth/login-guard.js';

function configWith(env) {
  return getConfig({ DB_ENGINE: 'sqlite', SQLITE_PATH: ':memory:', ...env });
}

test('getEmailProvider detecta provedor na ordem Resend > Brevo > SMTP', () => {
  assert.equal(getEmailProvider(configWith({})), null);
  assert.equal(
    getEmailProvider(configWith({ SMTP_HOST: 'smtp.example.com', SMTP_USER: 'u', SMTP_PASS: 'p' })),
    'smtp'
  );
  assert.equal(
    getEmailProvider(
      configWith({ SMTP_HOST: 'smtp.example.com', BREVO_API_KEY: 'k', EMAIL_FROM: 'a@b.com' })
    ),
    'brevo'
  );
  assert.equal(
    getEmailProvider(
      configWith({
        SMTP_HOST: 'smtp.example.com',
        BREVO_API_KEY: 'k',
        RESEND_API_KEY: 'r',
        EMAIL_FROM: 'a@b.com'
      })
    ),
    'resend'
  );
  assert.equal(
    getEmailProvider(
      configWith({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'smtp.example.com', SMTP_USER: 'u' })
    ),
    'smtp'
  );
  assert.equal(
    getEmailProvider(configWith({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'smtp.example.com' })),
    null
  );
  // Provedor explícito sem configuração não cai silenciosamente em outro
  assert.equal(getEmailProvider(configWith({ EMAIL_PROVIDER: 'resend' })), null);
});

test('isEmailConfigured e getEmailStatus refletem a configuração', () => {
  const semEmail = configWith({});
  assert.equal(isEmailConfigured(semEmail), false);
  assert.deepEqual(getEmailStatus(semEmail), { configured: false, provider: null, label: null });

  const comResend = configWith({ RESEND_API_KEY: 're_123', EMAIL_FROM: 'Tutor <no-reply@exemplo.com>' });
  assert.equal(isEmailConfigured(comResend), true);
  assert.deepEqual(getEmailStatus(comResend), { configured: true, provider: 'resend', label: 'Resend' });
});

test('templates de e-mail incluem o código e instruções claras', () => {
  const config = configWith({ EMAIL_APP_NAME: 'Tutor ENEM' });
  const verify = buildVerificationEmail(config, { code: '123456', name: 'Ana' });
  assert.match(verify.subject, /123456/);
  assert.match(verify.text, /Ana/);
  assert.match(verify.text, /123456/);
  assert.match(verify.html, /123456/);
  assert.match(verify.text, /15 minutos/);

  const reset = buildPasswordResetEmail(config, { code: '654321', name: 'Ana' });
  assert.match(reset.subject, /654321/);
  assert.match(reset.text, /redefinir a senha/);
  assert.match(reset.html, /654321/);
});

test('sendEmail usa a API do Resend e devolve o id', async () => {
  const config = configWith({
    RESEND_API_KEY: 're_test_key',
    EMAIL_FROM: 'Tutor ENEM <no-reply@exemplo.com>'
  });
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ id: 'email_123' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  try {
    const result = await sendEmail(config, {
      to: 'aluno@exemplo.com',
      subject: 'Código',
      text: 'Corpo',
      html: '<p>Corpo</p>'
    });
    assert.deepEqual(result, { provider: 'resend', id: 'email_123' });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.resend.com/emails');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer re_test_key');
    assert.deepEqual(calls[0].body.to, ['aluno@exemplo.com']);
    assert.equal(calls[0].body.subject, 'Código');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('sendEmail usa a API do Brevo quando configurado', async () => {
  const config = configWith({
    EMAIL_PROVIDER: 'brevo',
    BREVO_API_KEY: 'xkeysib-test',
    EMAIL_FROM: 'Tutor ENEM <no-reply@exemplo.com>'
  });
  assert.equal(getEmailProvider(config), 'brevo');
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), headers: init.headers, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ messageId: 'msg-1' }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  try {
    const result = await sendEmail(config, {
      to: 'aluno@exemplo.com',
      subject: 'Oi',
      text: 'Texto',
      html: '<p>Texto</p>'
    });
    assert.deepEqual(result, { provider: 'brevo', id: 'msg-1' });
    assert.equal(captured.url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(captured.headers['api-key'], 'xkeysib-test');
    assert.deepEqual(captured.body.sender, { name: 'Tutor ENEM', email: 'no-reply@exemplo.com' });
    assert.equal(captured.body.textContent, 'Texto');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('sendEmail lança EmailDeliveryError quando o provedor recusa', async () => {
  const config = configWith({ RESEND_API_KEY: 're_test', EMAIL_FROM: 'a@b.com' });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ message: 'Invalid API key' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  try {
    await assert.rejects(
      () => sendEmail(config, { to: 'x@y.com', subject: 's', text: 't', html: '<p>t</p>' }),
      (error) => error instanceof EmailDeliveryError && /Invalid API key/.test(error.message)
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('sendEmail sem provedor configurado falha com mensagem clara', async () => {
  const config = configWith({});
  await assert.rejects(
    () => sendEmail(config, { to: 'x@y.com', subject: 's', text: 't', html: '<p>t</p>' }),
    /Nenhum provedor de e-mail configurado/
  );
});

test('createAttemptGuard bloqueia após N falhas, expira e reseta', () => {
  let clock = 1_000_000;
  const guard = createAttemptGuard({
    maxAttempts: 3,
    windowMs: 60_000,
    blockMs: 120_000,
    now: () => clock
  });
  assert.equal(guard.check('k').allowed, true);
  guard.fail('k');
  guard.fail('k');
  assert.equal(guard.check('k').allowed, true);
  assert.equal(guard.check('k').remaining, 1);
  guard.fail('k');
  const blocked = guard.check('k');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterMs, 120_000);

  clock += 119_999;
  assert.equal(guard.check('k').allowed, false);
  clock += 1;
  assert.equal(guard.check('k').allowed, true);
  assert.equal(guard.check('k').remaining, 3);

  guard.fail('k');
  guard.reset('k');
  assert.equal(guard.check('k').remaining, 3);
});

test('createCooldownStore controla cooldown por chave', () => {
  let clock = 5_000;
  const cooldown = createCooldownStore({ ms: 60_000, now: () => clock });
  assert.equal(cooldown.remainingSeconds('a'), 0);
  cooldown.mark('a');
  assert.equal(cooldown.remainingSeconds('a'), 60);
  assert.equal(cooldown.remainingSeconds('b'), 0);
  clock += 30_000;
  assert.equal(cooldown.remainingSeconds('a'), 30);
  cooldown.clear('a');
  assert.equal(cooldown.remainingSeconds('a'), 0);
});
