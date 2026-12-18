import test from 'node:test';
import assert from 'node:assert/strict';
import { getConfig } from '../src/config/env.js';
import { createApp } from '../src/app.js';

test('API funciona imediatamente com SQLite nativo sem configurar MySQL', async () => {
  const config = getConfig({
    PORT: '0',
    DB_ENGINE: 'sqlite',
    SQLITE_PATH: ':memory:',
    AI_PROVIDER: 'groq'
  });

  const app = createApp(config);
  const server = app.listen(0);

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.database.engine, 'sqlite');
    assert.equal(health.database.connected, true);

    const temasRes = await fetch(`${baseUrl}/api/knowledge/temas`);
    assert.equal(temasRes.status, 200);
    const temas = await temasRes.json();
    assert.equal(temas.source, 'database');
    assert.equal(temas.themes.length, 4);

    const dashRes = await fetch(`${baseUrl}/api/metrics/dashboard`);
    assert.equal(dashRes.status, 401);

    // Validações por modo: não devem chegar ao provedor de IA
    const chatSemPergunta = await fetch(`${baseUrl}/api/tutor/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'chat', essayText: 'Texto qualquer.' })
    });
    assert.equal(chatSemPergunta.status, 400);

    const verifySemTexto = await fetch(`${baseUrl}/api/tutor/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'verify', question: 'Como melhoro?' })
    });
    assert.equal(verifySemTexto.status, 400);

    const liveSemTexto = await fetch(`${baseUrl}/api/tutor/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'live' })
    });
    assert.equal(liveSemTexto.status, 400);
  } finally {
    await app.locals.dbAdapter.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('API degrada graciosamente quando DB_ENGINE=mysql está offline', async () => {
  const config = getConfig({
    PORT: '0',
    DB_ENGINE: 'mysql',
    AI_PROVIDER: 'groq',
    DB_HOST: '127.0.0.1',
    DB_PORT: '39999'
  });

  const app = createApp(config);
  const server = app.listen(0);

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.database.engine, 'mysql');
    assert.equal(health.database.connected, false);

    const badAnalyze = await fetch(`${baseUrl}/api/tutor/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    assert.equal(badAnalyze.status, 400);
  } finally {
    await app.locals.dbAdapter.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
