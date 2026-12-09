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
      signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
      return {
        status: 'failed',
        error: `Webhook retornou HTTP ${response.status}`
      };
    }

    return { status: 'sent', error: null };
  } catch (error) {
    return { status: 'failed', error: error.message };
  }
}
