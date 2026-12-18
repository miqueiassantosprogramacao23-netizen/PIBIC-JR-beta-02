import test from 'node:test';
import assert from 'node:assert/strict';
import { getConfig } from '../src/config/env.js';
import { createAIProvider, listProvidersStatus } from '../src/ai/provider-factory.js';
import { OpenAICompatibleProvider } from '../src/ai/providers/openai-compatible.js';
import { GeminiProvider } from '../src/ai/providers/gemini.js';

test('provider-factory permite alternar entre Groq, OpenAI, Gemini e IA Local', () => {
  const config = getConfig({
    AI_PROVIDER: 'groq',
    GROQ_API_KEY: 'gsk_test',
    OPENAI_API_KEY: 'sk_test',
    GEMINI_API_KEY: 'gm_test',
    LOCAL_AI_BASE_URL: 'http://localhost:11434/v1'
  });

  const groq = createAIProvider(config);
  assert.ok(groq instanceof OpenAICompatibleProvider);
  assert.equal(groq.name, 'groq');

  const openai = createAIProvider(config, 'openai');
  assert.ok(openai instanceof OpenAICompatibleProvider);
  assert.equal(openai.name, 'openai');

  const local = createAIProvider(config, 'local');
  assert.ok(local instanceof OpenAICompatibleProvider);
  assert.equal(local.name, 'local');
  assert.equal(local.requiresApiKey, false);

  const gemini = createAIProvider(config, 'gemini');
  assert.ok(gemini instanceof GeminiProvider);
  assert.equal(gemini.name, 'gemini');

  const statuses = listProvidersStatus(config);
  assert.equal(statuses.length, 4);
  assert.ok(statuses.every((s) => s.configured === true));
});

test('getConfig rejeita DB_ENGINE inválido', () => {
  assert.throws(() => getConfig({ DB_ENGINE: 'postgres' }), /DB_ENGINE inválido/);
});

test('listProvidersStatus não marca IA local em localhost como configurada em produção', () => {
  const config = getConfig({
    NODE_ENV: 'production',
    LOCAL_AI_BASE_URL: 'http://localhost:11434/v1'
  });
  const localStatus = listProvidersStatus(config).find((s) => s.id === 'local');
  assert.equal(localStatus.configured, false);
});
