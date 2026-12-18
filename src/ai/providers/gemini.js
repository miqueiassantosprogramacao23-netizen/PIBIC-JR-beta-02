import { AIProviderError } from './openai-compatible.js';

export class GeminiProvider {
  constructor({ apiKey, model = 'gemini-2.5-flash' }) {
    this.name = 'gemini';
    this.apiKey = apiKey;
    this.model = model;
  }

  async generate({ systemPrompt, messages, temperature = 0.3, maxTokens = 1200, seed = null }) {
    if (!this.apiKey) {
      throw new AIProviderError(
        'Chave GEMINI_API_KEY não configurada no arquivo .env.',
        { provider: this.name, statusCode: 400, code: 'MISSING_API_KEY' }
      );
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    const body = {
      systemInstruction: {
        parts: [{ text: systemPrompt }]
      },
      contents: messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }]
      })),
      generationConfig: {
        temperature,
        maxOutputTokens: maxTokens,
        responseMimeType: 'application/json',
        ...(Number.isFinite(seed) ? { seed } : {})
      }
    };

    const start = performance.now();
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(45000)
      });
    } catch (error) {
      throw new AIProviderError(
        `Falha de conexão com Gemini API: ${error.message}`,
        { provider: this.name, statusCode: 503, code: 'NETWORK_ERROR', retryable: true }
      );
    }

    const latencyMs = Math.round(performance.now() - start);
    const rawBody = await response.text();
    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const apiMsg = payload?.error?.message || rawBody.slice(0, 240);
      const isRateLimit = response.status === 429;
      throw new AIProviderError(
        `Erro na API Gemini (HTTP ${response.status}): ${apiMsg}`,
        {
          provider: this.name,
          statusCode: isRateLimit ? 429 : 502,
          code: isRateLimit ? 'RATE_LIMIT' : 'UPSTREAM_ERROR',
          retryable: response.status >= 500
        }
      );
    }

    const content = payload?.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join('')
      .trim();

    if (!content) {
      throw new AIProviderError('Resposta vazia retornada pelo Gemini.', {
        provider: this.name,
        statusCode: 502,
        code: 'EMPTY_RESPONSE'
      });
    }

    return {
      provider: this.name,
      model: this.model,
      content,
      latencyMs,
      usage: {
        promptTokens: payload?.usageMetadata?.promptTokenCount ?? null,
        completionTokens: payload?.usageMetadata?.candidatesTokenCount ?? null,
        totalTokens: payload?.usageMetadata?.totalTokenCount ?? null
      }
    };
  }
}
