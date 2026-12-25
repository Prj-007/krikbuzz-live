import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
const env = process.env;
const production = env.NODE_ENV === 'production';

if (production && !env.JWT_SECRET) throw new Error('JWT_SECRET is required in production');

export const config = {
  port: Number(env.PORT ?? 4000),
  mongoUri: env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/krikbuzz',
  redisUrl: env.REDIS_URL ?? null,
  jwtSecret: env.JWT_SECRET ?? 'local-development-only',
  adminEmail: env.ADMIN_EMAIL ?? null,
  adminPassword: env.ADMIN_PASSWORD ?? null,
  ballIntervalMs: Number(env.BALL_INTERVAL_MS ?? 2500),
  // Commentary and summaries share this daily allowance, so chat moderation and
  // "Ask the match" always have quota left.
  llmBackgroundPerDay: Number(env.LLM_BACKGROUND_PER_DAY ?? 60),
  // Tried in this order. All of them speak the OpenAI chat-completions format.
  llmProviders: [
    {
      name: 'gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      key: env.GEMINI_API_KEY,
      model: env.GEMINI_MODEL ?? 'gemini-flash-lite-latest',
      extra: { reasoning_effort: 'low' },
    },
    {
      name: 'groq',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      key: env.GROQ_API_KEY,
      model: env.GROQ_MODEL ?? 'openai/gpt-oss-20b',
      extra: { reasoning_effort: 'low' },
    },
    {
      name: 'openrouter',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      key: env.OPENROUTER_API_KEY,
      model: env.OPENROUTER_MODEL ?? 'openrouter/free',
    },
  ].filter((p) => p.key),
};
