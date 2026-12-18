import { Router } from 'express';
import {
  clearSessionCookie,
  generateVerificationCode,
  hashPassword,
  requireAuth,
  setSessionCookie,
  signSessionToken,
  validateEmailFormat,
  validateStrongPassword,
  verifyPassword
} from '../auth/auth.js';

const CODE_TTL_MS = 15 * 60 * 1000; // 15 minutos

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

export function createAuthRouter({ config, repository }) {
  const router = Router();

  router.post('/register', async (req, res, next) => {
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

      const isProd = config?.nodeEnv === 'production';
      return res.status(201).json({
        requiresVerification: true,
        email: cleanEmail,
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

      if (!validateEmailFormat(cleanEmail) || !cleanCode) {
        return res.status(400).json({ error: 'Informe o e-mail e o código de verificação.' });
      }

      const user = await repository.findUserByEmail(cleanEmail);
      if (!user) {
        return res.status(404).json({ error: 'Conta não encontrada para este e-mail.' });
      }
      if (user.emailVerified) {
        return res.json({ verified: true, user: sanitizeUser(user) });
      }
      if (!user.verificationCodeHash || !user.verificationExpiresAt || Date.now() > user.verificationExpiresAt) {
        return res.status(400).json({ error: 'Código expirado. Solicite um novo código.' });
      }
      if (!verifyPassword(cleanCode, user.verificationCodeHash)) {
        return res.status(400).json({ error: 'Código de verificação inválido.' });
      }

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

  router.post('/resend-verification', async (req, res, next) => {
    try {
      const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
      if (!validateEmailFormat(cleanEmail)) {
        return res.status(400).json({ error: 'Informe um e-mail válido.' });
      }
      const user = await repository.findUserByEmail(cleanEmail);
      if (!user || user.emailVerified) {
        return res.json({ ok: true });
      }
      const code = generateVerificationCode();
      await repository.setVerificationCode(user.id, hashPassword(code), Date.now() + CODE_TTL_MS);
      const isProd = config?.nodeEnv === 'production';
      return res.json({ ok: true, ...(isProd ? {} : { devCode: code }) });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const { username, password } = req.body || {};
      const identifier = String(username || '').trim().toLowerCase();
      const cleanPass = String(password || '');

      if (!identifier || !cleanPass) {
        return res.status(400).json({ error: 'Informe usuário/e-mail e senha.' });
      }

      const user = identifier.includes('@')
        ? await repository.findUserByEmail(identifier)
        : await repository.findUserByUsername(identifier);

      if (!user || !verifyPassword(cleanPass, user.passwordHash)) {
        return res.status(401).json({ error: 'Usuário ou senha inválidos.' });
      }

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

  router.post('/forgot-password', async (req, res, next) => {
    try {
      const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
      if (!validateEmailFormat(cleanEmail)) {
        return res.status(400).json({ error: 'Informe um e-mail válido.' });
      }

      const user = await repository.findUserByEmail(cleanEmail);
      if (!user) {
        // Não vaza se o e-mail existe ou não
        return res.json({ ok: true });
      }

      const code = generateVerificationCode();
      await repository.setResetCode(user.id, hashPassword(code), Date.now() + CODE_TTL_MS);
      const isProd = config?.nodeEnv === 'production';
      return res.json({ ok: true, ...(isProd ? {} : { devCode: code }) });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/reset-password', async (req, res, next) => {
    try {
      const { email, code, newPassword } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanCode = String(code || '').trim();

      if (!validateEmailFormat(cleanEmail) || !cleanCode) {
        return res.status(400).json({ error: 'Informe o e-mail e o código de recuperação.' });
      }

      const passCheck = validateStrongPassword(newPassword);
      if (!passCheck.valid) {
        return res.status(400).json({ error: passCheck.error });
      }

      const user = await repository.findUserByEmail(cleanEmail);
      if (!user || !user.resetCodeHash || !user.resetExpiresAt || Date.now() > user.resetExpiresAt) {
        return res.status(400).json({ error: 'Código inválido ou expirado.' });
      }
      if (!verifyPassword(cleanCode, user.resetCodeHash)) {
        return res.status(400).json({ error: 'Código de recuperação inválido.' });
      }

      await repository.updatePassword(user.id, hashPassword(newPassword));
      return res.json({ ok: true });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/logout', (_req, res) => {
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  router.get('/me', requireAuth(config), async (req, res, next) => {
    try {
      const user = await repository.findUserById(req.user.userId);
      if (!user) {
        clearSessionCookie(res);
        return res.status(401).json({ error: 'Sessão inválida.' });
      }
      return res.json({ user: sanitizeUser(user) });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
