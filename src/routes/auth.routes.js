import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  clearSessionCookie,
  generateVerificationCode,
  hashPassword,
  requireAuth,
  setSessionCookie,
  signSessionToken,
  validateEmailFormat,
  validateStrongPassword,
  verifyPassword,
  verifyPasswordDummy
} from '../auth/auth.js';
import { createAttemptGuard, createCooldownStore } from '../auth/login-guard.js';
import { getOAuthProvidersStatus } from '../auth/oauth.js';
import {
  isEmailConfigured,
  sendPasswordResetEmail,
  sendVerificationEmail
} from '../services/email.service.js';

const CODE_TTL_MS = 15 * 60 * 1000; // 15 minutos
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 segundos entre reenvios
const CODE_TTL_MINUTES = Math.round(CODE_TTL_MS / 60000);

function sanitizeUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    displayName: user.displayName,
    level: user.level,
    role: user.role
  };
}

function rateLimitMessage(error) {
  return { error };
}

export function createAuthRouter({
  config,
  repository,
  loginGuard = createAttemptGuard({ maxAttempts: 5, windowMs: 15 * 60 * 1000, blockMs: 15 * 60 * 1000 }),
  codeGuard = createAttemptGuard({ maxAttempts: 5, windowMs: 15 * 60 * 1000, blockMs: 15 * 60 * 1000 }),
  resetGuard = createAttemptGuard({ maxAttempts: 5, windowMs: 15 * 60 * 1000, blockMs: 15 * 60 * 1000 }),
  resendCooldown = createCooldownStore({ ms: RESEND_COOLDOWN_MS })
} = {}) {
  const router = Router();
  const isProd = config?.nodeEnv === 'production';

  // Respostas de autenticação nunca devem ser cacheadas por proxies/navegador.
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Limites por rota (além do limite global de /api/auth em src/app.js).
  const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: rateLimitMessage('Muitos cadastros a partir deste IP. Aguarde um pouco antes de tentar novamente.')
  });

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: rateLimitMessage('Muitas tentativas de login a partir deste IP. Aguarde alguns minutos.')
  });

  const recoveryLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: rateLimitMessage('Muitas solicitações de código. Aguarde alguns minutos.')
  });

  const emailUnavailable = (res) => {
    if (isProd && !isEmailConfigured(config)) {
      res.status(503).json({
        error: 'O envio de e-mails ainda não está configurado no servidor (SMTP, Resend ou Brevo). Avise o administrador.',
        code: 'EMAIL_NOT_CONFIGURED'
      });
      return true;
    }
    return false;
  };

  const sendCodeEmail = async (type, { to, code, name }) => {
    if (!isEmailConfigured(config)) {
      return { configured: false, sent: false, error: null };
    }
    try {
      if (type === 'verify') {
        await sendVerificationEmail(config, { to, code, name, expiresMinutes: CODE_TTL_MINUTES });
      } else {
        await sendPasswordResetEmail(config, { to, code, name, expiresMinutes: CODE_TTL_MINUTES });
      }
      return { configured: true, sent: true, error: null };
    } catch (error) {
      console.error(`[auth] Falha ao enviar e-mail (${type}) via ${error.provider || 'provedor'}: ${error.message}`);
      return { configured: true, sent: false, error };
    }
  };

  router.get('/providers', (_req, res) => {
    return res.json({ providers: getOAuthProvidersStatus(config) });
  });

  router.post('/register', registerLimiter, async (req, res, next) => {
    try {
      const { username, email, password, displayName, level = 'iniciante' } = req.body || {};
      const cleanUser = String(username || '').trim().toLowerCase();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanPass = String(password || '');
      const cleanName = String(displayName || cleanUser).trim().slice(0, 80);

      if (cleanUser.length < 3 || !/^[a-z0-9._-]+$/.test(cleanUser)) {
        return res.status(400).json({
          error: 'Usuário deve ter pelo menos 3 caracteres (letras, números, ".", "_" ou "-").'
        });
      }
      if (!validateEmailFormat(cleanEmail)) {
        return res.status(400).json({ error: 'Informe um endereço de e-mail válido.' });
      }
      const passCheck = validateStrongPassword(cleanPass);
      if (!passCheck.valid) {
        return res.status(400).json({ error: passCheck.error });
      }

      if (emailUnavailable(res)) return undefined;

      if (await repository.findUserByUsername(cleanUser)) {
        return res.status(409).json({ error: 'Este nome de usuário já está em uso.' });
      }
      if (await repository.findUserByEmail(cleanEmail)) {
        return res.status(409).json({ error: 'Este e-mail já está cadastrado.' });
      }

      const code = generateVerificationCode();
      const codeHash = hashPassword(code);
      const expiresAt = Date.now() + CODE_TTL_MS;
      const passwordHash = hashPassword(cleanPass);

      const user = await repository.createUser({
        username: cleanUser,
        email: cleanEmail,
        passwordHash,
        displayName: cleanName,
        level: ['iniciante', 'intermediario', 'avancado'].includes(level) ? level : 'iniciante',
        emailVerified: false,
        verificationCodeHash: codeHash,
        verificationExpiresAt: expiresAt
      });

      const delivery = await sendCodeEmail('verify', { to: cleanEmail, code, name: cleanName });
      if (delivery.sent) resendCooldown.mark(`verify:${cleanEmail}`);

      if (delivery.configured && !delivery.sent && isProd) {
        // Não deixa conta órfã sem conseguir verificar o e-mail.
        try {
          if (typeof repository.deleteUserById === 'function') {
            await repository.deleteUserById(user.id);
          }
        } catch (cleanupError) {
          console.error('[auth] Falha ao remover conta após erro de e-mail:', cleanupError.message);
        }
        return res.status(502).json({
          error: 'Não foi possível enviar o e-mail de verificação agora. Verifique o endereço e tente novamente em instantes.',
          code: 'EMAIL_SEND_FAILED'
        });
      }

      if (!delivery.sent && isProd) {
        // Defensivo: em produção nunca seguimos sem confirmar o envio.
        try {
          if (typeof repository.deleteUserById === 'function') {
            await repository.deleteUserById(user.id);
          }
        } catch (cleanupError) {
          console.error('[auth] Falha ao remover conta sem e-mail enviado:', cleanupError.message);
        }
        return res.status(503).json({
          error: 'O envio de e-mails ainda não está configurado no servidor. Avise o administrador.',
          code: 'EMAIL_NOT_CONFIGURED'
        });
      }

      return res.status(201).json({
        requiresVerification: true,
        email: cleanEmail,
        emailSent: delivery.sent,
        message: delivery.sent
          ? 'Enviamos um código de verificação para o seu e-mail.'
          : 'Conta criada. Confirme o e-mail com o código exibido no modo de desenvolvimento.',
        user: sanitizeUser(user),
        ...(isProd ? {} : { devCode: code })
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/verify-email', async (req, res, next) => {
    try {
      const { email, code } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanCode = String(code || '').trim();

      if (!validateEmailFormat(cleanEmail) || !cleanCode || !/^\d{6}$/.test(cleanCode)) {
        return res.status(400).json({ error: 'Informe o e-mail e o código de 6 dígitos.' });
      }

      const guardKey = `verify:${cleanEmail}`;
      const gate = codeGuard.check(guardKey);
      if (!gate.allowed) {
        const minutes = Math.max(1, Math.ceil(gate.retryAfterMs / 60000));
        return res.status(429).json({
          error: `Muitas tentativas incorretas. Solicite um novo código ou tente novamente em ${minutes} minuto(s).`,
          code: 'VERIFY_LOCKED',
          retryAfterSeconds: Math.ceil(gate.retryAfterMs / 1000)
        });
      }

      const user = await repository.findUserByEmail(cleanEmail);
      if (!user) {
        codeGuard.fail(guardKey);
        return res.status(400).json({ error: 'Código de verificação inválido ou expirado.' });
      }
      if (user.emailVerified) {
        codeGuard.reset(guardKey);
        return res.json({ verified: true, user: sanitizeUser(user) });
      }
      if (!user.verificationCodeHash || !user.verificationExpiresAt || Date.now() > user.verificationExpiresAt) {
        return res.status(400).json({ error: 'Código expirado. Solicite um novo código.' });
      }
      if (!verifyPassword(cleanCode, user.verificationCodeHash)) {
        codeGuard.fail(guardKey);
        const remaining = Math.max(0, gate.remaining - 1);
        return res.status(400).json({
          error:
            remaining > 0
              ? `Código de verificação inválido. Restam ${remaining} tentativa(s).`
              : 'Código de verificação inválido. Solicite um novo código.',
          attemptsRemaining: remaining
        });
      }

      codeGuard.reset(guardKey);
      await repository.markEmailVerified(user.id);
      const token = signSessionToken(
        { userId: user.id, username: user.username, role: user.role },
        config
      );
      setSessionCookie(res, token, config);

      return res.json({
        verified: true,
        user: sanitizeUser({ ...user, emailVerified: true })
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/resend-verification', recoveryLimiter, async (req, res, next) => {
    try {
      const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
      if (!validateEmailFormat(cleanEmail)) {
        return res.status(400).json({ error: 'Informe um e-mail válido.' });
      }

      if (emailUnavailable(res)) return undefined;

      const user = await repository.findUserByEmail(cleanEmail);
      if (!user || user.emailVerified) {
        return res.json({ ok: true, emailSent: false });
      }

      const cooldownKey = `verify:${cleanEmail}`;
      const wait = resendCooldown.remainingSeconds(cooldownKey);
      if (wait > 0) {
        return res.status(429).json({
          error: `Aguarde ${wait} segundo(s) para solicitar outro código.`,
          code: 'RESEND_COOLDOWN',
          retryAfterSeconds: wait
        });
      }

      const code = generateVerificationCode();
      const codeHash = hashPassword(code);
      await repository.setVerificationCode(user.id, codeHash, Date.now() + CODE_TTL_MS);
      codeGuard.reset(`verify:${cleanEmail}`);
      resendCooldown.mark(cooldownKey);

      const delivery = await sendCodeEmail('verify', { to: cleanEmail, code, name: user.displayName });

      if (delivery.configured && !delivery.sent && isProd) {
        return res.status(502).json({
          error: 'Não foi possível enviar o e-mail de verificação agora. Tente novamente em instantes.',
          code: 'EMAIL_SEND_FAILED'
        });
      }

      return res.json({
        ok: true,
        emailSent: delivery.sent,
        message: delivery.sent
          ? 'Enviamos um novo código para o seu e-mail.'
          : 'Novo código gerado no modo de desenvolvimento.',
        ...(isProd ? {} : { devCode: code })
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/login', loginLimiter, async (req, res, next) => {
    try {
      const { username, password } = req.body || {};
      const identifier = String(username || '').trim().toLowerCase();
      const cleanPass = String(password || '');

      if (!identifier || !cleanPass) {
        return res.status(400).json({ error: 'Informe usuário/e-mail e senha.' });
      }

      const guardKey = `login:${identifier}`;
      const gate = loginGuard.check(guardKey);
      if (!gate.allowed) {
        const minutes = Math.max(1, Math.ceil(gate.retryAfterMs / 60000));
        return res.status(429).json({
          error: `Muitas tentativas de login. Tente novamente em ${minutes} minuto(s) ou redefina sua senha.`,
          code: 'LOGIN_LOCKED',
          retryAfterSeconds: Math.ceil(gate.retryAfterMs / 1000)
        });
      }

      const user = identifier.includes('@')
        ? await repository.findUserByEmail(identifier)
        : await repository.findUserByUsername(identifier);

      // Sempre executa o scrypt (hash real ou falso) para não vazar tempo de resposta.
      const passwordOk = user
        ? verifyPassword(cleanPass, user.passwordHash)
        : (verifyPasswordDummy(cleanPass), false);

      if (!user || !passwordOk) {
        loginGuard.fail(guardKey);
        const remaining = Math.max(0, gate.remaining - 1);
        return res.status(401).json({
          error:
            remaining > 0
              ? 'Usuário ou senha inválidos.'
              : 'Usuário ou senha inválidos. Muitas tentativas: aguarde alguns minutos antes de tentar novamente.',
          attemptsRemaining: remaining
        });
      }

      loginGuard.reset(guardKey);

      if (!user.emailVerified) {
        return res.status(403).json({
          error: 'E-mail ainda não verificado. Confirme seu código antes de entrar.',
          code: 'EMAIL_NOT_VERIFIED',
          email: user.email
        });
      }

      const token = signSessionToken(
        { userId: user.id, username: user.username, role: user.role },
        config
      );
      setSessionCookie(res, token, config);

      return res.json({ user: sanitizeUser(user) });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/forgot-password', recoveryLimiter, async (req, res, next) => {
    try {
      const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
      if (!validateEmailFormat(cleanEmail)) {
        return res.status(400).json({ error: 'Informe um e-mail válido.' });
      }

      if (emailUnavailable(res)) return undefined;

      const cooldownKey = `reset:${cleanEmail}`;
      const wait = resendCooldown.remainingSeconds(cooldownKey);
      if (wait > 0) {
        // Responde 200 para não revelar existência da conta.
        return res.json({
          ok: true,
          emailSent: false,
          cooldownSeconds: wait,
          message: `Aguarde ${wait} segundo(s) para solicitar outro código.`
        });
      }

      const user = await repository.findUserByEmail(cleanEmail);
      if (!user) {
        // Não vaza se o e-mail existe ou não
        return res.json({
          ok: true,
          emailSent: false,
          message: 'Se o e-mail estiver cadastrado, enviaremos um código de recuperação.'
        });
      }

      const code = generateVerificationCode();
      const codeHash = hashPassword(code);
      await repository.setResetCode(user.id, codeHash, Date.now() + CODE_TTL_MS);
      resetGuard.reset(`reset:${cleanEmail}`);
      resendCooldown.mark(cooldownKey);

      const delivery = await sendCodeEmail('reset', { to: cleanEmail, code, name: user.displayName });

      if (delivery.configured && !delivery.sent && isProd) {
        return res.status(502).json({
          error: 'Não foi possível enviar o e-mail de recuperação agora. Tente novamente em instantes.',
          code: 'EMAIL_SEND_FAILED'
        });
      }

      return res.json({
        ok: true,
        emailSent: delivery.sent,
        message: delivery.sent
          ? 'Se o e-mail estiver cadastrado, enviaremos um código de recuperação.'
          : 'Se o e-mail existir, o código de recuperação foi gerado no modo de desenvolvimento.',
        ...(isProd ? {} : { devCode: code })
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/reset-password', async (req, res, next) => {
    try {
      const { email, code, newPassword } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanCode = String(code || '').trim();

      if (!validateEmailFormat(cleanEmail) || !cleanCode || !/^\d{6}$/.test(cleanCode)) {
        return res.status(400).json({ error: 'Informe o e-mail e o código de 6 dígitos.' });
      }

      const passCheck = validateStrongPassword(newPassword);
      if (!passCheck.valid) {
        return res.status(400).json({ error: passCheck.error });
      }

      const guardKey = `reset:${cleanEmail}`;
      const gate = resetGuard.check(guardKey);
      if (!gate.allowed) {
        const minutes = Math.max(1, Math.ceil(gate.retryAfterMs / 60000));
        return res.status(429).json({
          error: `Muitas tentativas incorretas. Solicite um novo código ou tente novamente em ${minutes} minuto(s).`,
          code: 'RESET_LOCKED',
          retryAfterSeconds: Math.ceil(gate.retryAfterMs / 1000)
        });
      }

      const user = await repository.findUserByEmail(cleanEmail);
      if (!user || !user.resetCodeHash || !user.resetExpiresAt || Date.now() > user.resetExpiresAt) {
        return res.status(400).json({ error: 'Código inválido ou expirado.' });
      }
      if (!verifyPassword(cleanCode, user.resetCodeHash)) {
        resetGuard.fail(guardKey);
        return res.status(400).json({ error: 'Código de recuperação inválido.' });
      }

      resetGuard.reset(guardKey);
      await repository.updatePassword(user.id, hashPassword(newPassword));
      resendCooldown.clear(`reset:${cleanEmail}`);
      loginGuard.reset(`login:${cleanEmail}`);
      if (user.username) loginGuard.reset(`login:${String(user.username).toLowerCase()}`);

      return res.json({ ok: true });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/logout', (_req, res) => {
    clearSessionCookie(res, config);
    return res.json({ ok: true });
  });

  router.get('/me', requireAuth(config), async (req, res, next) => {
    try {
      const user = await repository.findUserById(req.user.userId);
      if (!user) {
        clearSessionCookie(res, config);
        return res.status(401).json({ error: 'Sessão inválida.' });
      }
      return res.json({ user: sanitizeUser(user) });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
