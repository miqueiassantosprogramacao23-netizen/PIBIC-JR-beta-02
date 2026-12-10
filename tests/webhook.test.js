import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { dispatchSheetsWebhook } from '../src/integrations/sheets-webhook.js';

test('dispatchSheetsWebhook retorna skipped quando URL está vazia', async () => {
  const res = await dispatchSheetsWebhook({ url: '', secret: 'x' }, {});
  assert.equal(res.status, 'skipped');
});

test('dispatchSheetsWebhook detecta erro lógico { ok: false } mesmo em HTTP 200 (padrão Apps Script)', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'Unauthorized webhook secret' }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const result = await dispatchSheetsWebhook(
      { url: `http://127.0.0.1:${port}/exec`, secret: 'errado' },
      { studentName: 'Teste' }
    );
    assert.equal(result.status, 'failed');
    assert.match(result.error, /Unauthorized webhook secret/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('dispatchSheetsWebhook retorna sent quando Apps Script responde { ok: true }', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, recorded: true }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const result = await dispatchSheetsWebhook(
      { url: `http://127.0.0.1:${port}/exec`, secret: 'certo' },
      { studentName: 'Teste' }
    );
    assert.equal(result.status, 'sent');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
