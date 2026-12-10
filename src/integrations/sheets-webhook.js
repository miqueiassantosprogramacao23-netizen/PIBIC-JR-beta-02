export async function dispatchSheetsWebhook(webhookConfig, payload) {
  if (!webhookConfig?.url) {
    return { status: 'skipped', reason: 'SHEETS_WEBHOOK_URL não configurada' };
  }

  try {
    const response = await fetch(webhookConfig.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: webhookConfig.secret || '',
        ...payload
      }),
      signal: AbortSignal.timeout(12000)
    });

    const rawBody = await response.text();
    let parsed = null;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      return {
        status: 'failed',
        error: `Webhook retornou HTTP ${response.status}`
      };
    }

    // Google Apps Script retorna HTTP 200 mesmo quando o segredo falha ({ ok: false, error: ... })
    if (parsed && parsed.ok === false) {
      return {
        status: 'failed',
        error: parsed.error || 'Erro retornado pelo Google Apps Script'
      };
    }

    return { status: 'sent', error: null };
  } catch (error) {
    return { status: 'failed', error: error.message };
  }
}
