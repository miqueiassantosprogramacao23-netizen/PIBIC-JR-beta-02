import nodemailer from 'nodemailer';

const PROVIDER_LABELS = {
  resend: 'Resend',
  brevo: 'Brevo',
  smtp: 'SMTP'
};

const REQUEST_TIMEOUT_MS = 15000;

export class EmailDeliveryError extends Error {
  constructor(message, { provider = null, cause = null } = {}) {
    super(message);
    this.name = 'EmailDeliveryError';
    this.provider = provider;
    this.cause = cause;
  }
}

/**
 * Descobre qual provedor de e-mail será usado.
 * Ordem: provedor explícito (se configurado) ou primeiro disponível (Resend > Brevo > SMTP).
 */
export function getEmailProvider(config) {
  const email = config?.email;
  if (!email) return null;

  const explicit = String(email.provider || 'auto').toLowerCase();
  const resendReady = Boolean(email.resend?.apiKey && email.from);
  const brevoReady = Boolean(email.brevo?.apiKey && email.from);
  const smtp = email.smtp || {};
  const smtpReady = Boolean(smtp.host && (smtp.from || smtp.user));

  if (explicit === 'resend') return resendReady ? 'resend' : null;
  if (explicit === 'brevo') return brevoReady ? 'brevo' : null;
  if (explicit === 'smtp') return smtpReady ? 'smtp' : null;

  if (resendReady) return 'resend';
  if (brevoReady) return 'brevo';
  if (smtpReady) return 'smtp';
  return null;
}

export function isEmailConfigured(config) {
  return Boolean(getEmailProvider(config));
}

export function getEmailStatus(config) {
  const provider = getEmailProvider(config);
  return {
    configured: Boolean(provider),
    provider,
    label: provider ? PROVIDER_LABELS[provider] : null
  };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function parseFromAddress(from, fallbackName) {
  const raw = String(from || '').trim();
  const match = raw.match(/^(.*)<([^>]+)>$/);
  if (match) {
    return {
      name: match[1].trim().replace(/^"|"$/g, '') || fallbackName,
      address: match[2].trim()
    };
  }
  return { name: fallbackName, address: raw };
}

async function postJson(url, { headers, body, provider }) {
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (error) {
    throw new EmailDeliveryError(`Falha de conexão com o provedor ${provider}: ${error.message}`, {
      provider,
      cause: error
    });
  }

  const raw = await response.text();
  let data = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const detail =
      data?.message ||
      data?.error?.message ||
      data?.error ||
      (typeof data === 'string' ? data : '') ||
      `HTTP ${response.status}`;
    throw new EmailDeliveryError(`Provedor ${provider} recusou o envio: ${detail}`, { provider });
  }
  return data;
}

let cachedSmtpTransport = null;
let cachedSmtpKey = '';

function getSmtpTransport(smtp) {
  const key = [smtp.host, smtp.port, smtp.secure, smtp.user].join('|');
  if (cachedSmtpTransport && cachedSmtpKey === key) return cachedSmtpTransport;
  cachedSmtpTransport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: Boolean(smtp.secure),
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
    connectionTimeout: REQUEST_TIMEOUT_MS,
    greetingTimeout: 10000,
    socketTimeout: 20000
  });
  cachedSmtpKey = key;
  return cachedSmtpTransport;
}

/**
 * Envia um e-mail transacional usando o provedor configurado.
 * Lança EmailDeliveryError em caso de falha.
 */
export async function sendEmail(config, { to, subject, text, html }) {
  const provider = getEmailProvider(config);
  if (!provider) {
    throw new EmailDeliveryError('Nenhum provedor de e-mail configurado no servidor.', { provider: null });
  }

  const email = config.email;
  const from = provider === 'smtp' ? email.smtp.from : email.from;
  const fromParsed = parseFromAddress(from, email.appName || 'Tutor ENEM');

  if (provider === 'resend') {
    const data = await postJson('https://api.resend.com/emails', {
      provider: 'Resend',
      headers: { Authorization: `Bearer ${email.resend.apiKey}` },
      body: {
        from: fromParsed.name ? `${fromParsed.name} <${fromParsed.address}>` : fromParsed.address,
        to: [to],
        subject,
        text,
        html
      }
    });
    return { provider, id: data?.id || null };
  }

  if (provider === 'brevo') {
    const data = await postJson('https://api.brevo.com/v3/smtp/email', {
      provider: 'Brevo',
      headers: { 'api-key': email.brevo.apiKey, Accept: 'application/json' },
      body: {
        sender: { name: fromParsed.name, email: fromParsed.address },
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html
      }
    });
    return { provider, id: data?.messageId || null };
  }

  // SMTP (Gmail, Brevo SMTP, Mailgun, etc.)
  try {
    const info = await getSmtpTransport(email.smtp).sendMail({
      from: fromParsed.name ? `"${fromParsed.name}" <${fromParsed.address}>` : fromParsed.address,
      to,
      subject,
      text,
      html
    });
    return { provider, id: info?.messageId || null };
  } catch (error) {
    throw new EmailDeliveryError(`Falha SMTP ao enviar e-mail: ${error.message}`, {
      provider: 'smtp',
      cause: error
    });
  }
}

function layoutHtml({ appName, title, intro, code, footer }) {
  return `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:24px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2328;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #d0d7de;border-radius:10px;">
      <tr>
        <td style="padding:22px 24px 8px;">
          <div style="font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#0969da;">${escapeHtml(appName)}</div>
          <h1 style="margin:10px 0 8px;font-size:20px;">${escapeHtml(title)}</h1>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#424a53;">${escapeHtml(intro)}</p>
        </td>
      </tr>
      <tr>
        <td style="padding:0 24px 20px;">
          <div style="font-size:32px;font-weight:700;letter-spacing:.18em;text-align:center;padding:14px 10px;background:#f6f8fa;border:1px solid #d0d7de;border-radius:8px;color:#1f2328;">${escapeHtml(code)}</div>
        </td>
      </tr>
      <tr>
        <td style="padding:0 24px 22px;">
          <p style="margin:0;font-size:13px;line-height:1.5;color:#57606a;">${escapeHtml(footer)}</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function buildVerificationEmail(config, { code, name, expiresMinutes = 15 }) {
  const appName = config?.email?.appName || 'Tutor Socrático ENEM';
  const greeting = name ? `Olá, ${name}!` : 'Olá!';
  const subject = `${appName}: seu código de verificação é ${code}`;
  const intro = `${greeting} Use o código abaixo para confirmar seu e-mail e ativar sua conta. Ele expira em ${expiresMinutes} minutos.`;
  const footer = `Se você não criou esta conta, ignore este e-mail. Nunca compartilhe este código com ninguém.`;
  return {
    subject,
    text: `${greeting}\n\nSeu código de verificação é: ${code}\n\nEle expira em ${expiresMinutes} minutos.\nSe você não criou esta conta, ignore este e-mail.`,
    html: layoutHtml({ appName, title: 'Confirme seu e-mail', intro, code, footer })
  };
}

export function buildPasswordResetEmail(config, { code, name, expiresMinutes = 15 }) {
  const appName = config?.email?.appName || 'Tutor Socrático ENEM';
  const greeting = name ? `Olá, ${name}!` : 'Olá!';
  const subject = `${appName}: código para redefinir sua senha (${code})`;
  const intro = `${greeting} Recebemos um pedido para redefinir a senha da sua conta. Use o código abaixo. Ele expira em ${expiresMinutes} minutos.`;
  const footer = `Se você não pediu a redefinição, ignore este e-mail — sua senha atual continua valendo. Nunca compartilhe este código.`;
  return {
    subject,
    text: `${greeting}\n\nSeu código para redefinir a senha é: ${code}\n\nEle expira em ${expiresMinutes} minutos.\nSe você não pediu, ignore este e-mail.`,
    html: layoutHtml({ appName, title: 'Redefinir senha', intro, code, footer })
  };
}

export async function sendVerificationEmail(config, { to, code, name, expiresMinutes = 15 }) {
  const content = buildVerificationEmail(config, { code, name, expiresMinutes });
  return sendEmail(config, { to, ...content });
}

export async function sendPasswordResetEmail(config, { to, code, name, expiresMinutes = 15 }) {
  const content = buildPasswordResetEmail(config, { code, name, expiresMinutes });
  return sendEmail(config, { to, ...content });
}
