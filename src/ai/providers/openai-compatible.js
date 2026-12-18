export class AIProviderError extends Error {
  constructor(message, { provider, statusCode = 500, code = 'AI_PROVIDER_ERROR', retryable = false } = {}) {
    super(message);
    this.name = 'AIProviderError';
    this.provider = provider;
    this.statusCode = statusCode;
    this.code = code;
    this.retryable = retryable;
  }
}

export class OpenAICompatibleProvider {
  constructor({ name, baseUrl, apiKey, model, requiresApiKey = true, supportsJsonMode = true }) {
    this.name = name;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.model = model;
    this.requiresApiKey = requiresApiKey;
    this.supportsJsonMode = supportsJsonMode;
  }

  async generate({ systemPrompt, messages, temperature = 0.3, maxTokens = 1200, seed = null }) {
    if (this.requiresApiKey && !this.apiKey) {
      throw new AIProviderError(
        `Chave de API não configurada para o provedor "${this.name}". Configure no arquivo .env.`,
        { provider: this.name, statusCode: 400, code: 'MISSING_API_KEY' }
      );
    }

    const endpoint = `${this.baseUrl}/chat/completions`;
    const body = {
      model: this.model,
      temperature,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages.map((m) => ({ role: m.role, content: m.content }))
      ]
    };

    if (this.supportsJsonMode) {
      body.response_format = { type: 'json_object' };
    }

    if (Number.isFinite(seed)) {
      body.seed = seed;
    }

    const headers = { 'Content-Type': 'application/json' };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const start = performance.now();
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(45000)
      });
    } catch (error) {
      throw new AIProviderError(
        `Falha de conexão com ${this.name} (${this.baseUrl}): ${error.message}`,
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
      // Alguns modelos locais rejeitam response_format; tenta uma vez sem ele
      if (response.status === 400 && this.supportsJsonMode && rawBody.includes('response_format')) {
        this.supportsJsonMode = false;
        return this.generate({ systemPrompt, messages, temperature, maxTokens });
      }

      const apiMsg = payload?.error?.message || rawBody.slice(0, 240);
      const isRateLimit = response.status === 429;
      throw new AIProviderError(
        `Erro na API ${this.name} (HTTP ${response.status}): ${apiMsg}`,
        {
          provider: this.name,
          statusCode: isRateLimit ? 429 : 502,
          code: isRateLimit ? 'RATE_LIMIT' : 'UPSTREAM_ERROR',
          retryable: response.status >= 500
        }
      );
    }

    const content = payload?.choices?.[0]?.message?.content;
    if (!content) {
      throw new AIProviderError(`Resposta vazia retornada por ${this.name}.`, {
        provider: this.name,
        statusCode: 502,
        code: 'EMPTY_RESPONSE'
      });
    }

    return {
      provider: this.name,
      model: payload?.model || this.model,
      content,
      latencyMs,
      usage: {
        promptTokens: payload?.usage?.prompt_tokens ?? null,
        completionTokens: payload?.usage?.completion_tokens ?? null,
        totalTokens: payload?.usage?.total_tokens ?? null
      }
    };
  }
}
