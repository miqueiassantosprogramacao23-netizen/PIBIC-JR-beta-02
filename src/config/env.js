import dotenv from 'dotenv';

dotenv.config();

const VALID_PROVIDERS = new Set(['groq', 'openai', 'gemini', 'local']);

function toInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toFloat(value, fallback) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function getConfig(env = process.env) {
  const aiProvider = (env.AI_PROVIDER || 'groq').toLowerCase().trim();
  if (!VALID_PROVIDERS.has(aiProvider)) {
    throw new Error(
      `AI_PROVIDER inválido: "${aiProvider}". Use um de: ${Array.from(VALID_PROVIDERS).join(', ')}.`
    );
  }

  return {
    port: toInt(env.PORT, 3000),
    nodeEnv: env.NODE_ENV || 'development',
    corsOrigin: env.CORS_ORIGIN || '*',
    ai: {
      provider: aiProvider,
      model: env.AI_MODEL || '',
      temperature: toFloat(env.AI_TEMPERATURE, 0.3),
      maxTokens: toInt(env.AI_MAX_TOKENS, 1200),
      groq: {
        apiKey: env.GROQ_API_KEY || '',
        baseUrl: (env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, ''),
        defaultModel: 'qwen/qwen3.8-27b'
      },
      openai: {
        apiKey: env.OPENAI_API_KEY || '',
        baseUrl: (env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
        defaultModel: 'gpt-4o-mini'
      },
      gemini: {
        apiKey: env.GEMINI_API_KEY || '',
        defaultModel: env.GEMINI_MODEL || 'gemini-2.5-flash'
      },
      local: {
        apiKey: env.LOCAL_AI_API_KEY || 'ollama',
        baseUrl: (env.LOCAL_AI_BASE_URL || 'http://localhost:11434/v1').replace(/\/+$/, ''),
        defaultModel: env.LOCAL_AI_MODEL || 'qwen2.5:7b'
      }
    },
    db: {
      engine: (env.DB_ENGINE || 'sqlite').toLowerCase().trim(),
      sqlitePath: env.SQLITE_PATH || './data/enem_tutor.db',
      url: env.DATABASE_URL || '',
      host: env.DB_HOST || '127.0.0.1',
      port: toInt(env.DB_PORT, 3306),
      user: env.DB_USER || 'root',
      password: env.DB_PASSWORD || '',
      database: env.DB_NAME || 'enem_tutor_ic',
      ssl: String(env.DB_SSL || 'false').toLowerCase() === 'true'
    },
    webhook: {
      url: env.SHEETS_WEBHOOK_URL || '',
      secret: env.SHEETS_WEBHOOK_SECRET || ''
    }
  };
}
