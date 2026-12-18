import { OpenAICompatibleProvider, AIProviderError } from './providers/openai-compatible.js';
import { GeminiProvider } from './providers/gemini.js';

export function createAIProvider(config, overrideProvider, overrideModel) {
  const providerName = (overrideProvider || config.ai.provider || 'groq').toLowerCase().trim();

  switch (providerName) {
    case 'groq':
      return new OpenAICompatibleProvider({
        name: 'groq',
        baseUrl: config.ai.groq.baseUrl,
        apiKey: config.ai.groq.apiKey,
        model: overrideModel || config.ai.model || config.ai.groq.defaultModel,
        requiresApiKey: true,
        supportsJsonMode: true
      });

    case 'openai':
      return new OpenAICompatibleProvider({
        name: 'openai',
        baseUrl: config.ai.openai.baseUrl,
        apiKey: config.ai.openai.apiKey,
        model: overrideModel || config.ai.model || config.ai.openai.defaultModel,
        requiresApiKey: true,
        supportsJsonMode: true
      });

    case 'local':
      return new OpenAICompatibleProvider({
        name: 'local',
        baseUrl: config.ai.local.baseUrl,
        apiKey: config.ai.local.apiKey,
        model: overrideModel || config.ai.local.defaultModel,
        requiresApiKey: false,
        supportsJsonMode: true
      });

    case 'gemini':
      return new GeminiProvider({
        apiKey: config.ai.gemini.apiKey,
        model: overrideModel || config.ai.gemini.defaultModel
      });

    default:
      throw new AIProviderError(`Provedor de IA desconhecido: "${providerName}".`, {
        provider: providerName,
        statusCode: 400,
        code: 'UNKNOWN_PROVIDER'
      });
  }
}

export function listProvidersStatus(config) {
  return [
    {
      id: 'groq',
      label: 'Groq Cloud (Gratuito - 8k TPM)',
      configured: Boolean(config.ai.groq.apiKey),
      defaultModel: config.ai.provider === 'groq' && config.ai.model
        ? config.ai.model
        : config.ai.groq.defaultModel,
      isDefault: config.ai.provider === 'groq'
    },
    {
      id: 'gemini',
      label: 'Google Gemini API',
      configured: Boolean(config.ai.gemini.apiKey),
      defaultModel: config.ai.gemini.defaultModel,
      isDefault: config.ai.provider === 'gemini'
    },
    {
      id: 'openai',
      label: 'OpenAI API',
      configured: Boolean(config.ai.openai.apiKey),
      defaultModel: config.ai.provider === 'openai' && config.ai.model
        ? config.ai.model
        : config.ai.openai.defaultModel,
      isDefault: config.ai.provider === 'openai'
    },
    {
      id: 'local',
      label: 'IA Local (Ollama / LM Studio)',
      configured:
        Boolean(config.ai.local.baseUrl) &&
        !(
          config.nodeEnv === 'production' &&
          /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(config.ai.local.baseUrl)
        ),
      defaultModel: config.ai.local.defaultModel,
      isDefault: config.ai.provider === 'local'
    }
  ];
}
