import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://postgres:postgres@localhost:5432/krikbuzz_live?schema=public'),
  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET must be at least 16 characters')
    .default('dev-only-krikbuzz-secret-change-me-32chars'),
  JWT_EXPIRES_IN: z.string().min(1).default('7d'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().min(1).default('gemini-2.5-flash'),
  FRONTEND_URL: z.string().min(1).default('http://localhost:3000'),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(500).max(3000).default(2500),
  DISABLE_AUTO_SIMULATOR: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v === 'true'),
  ADMIN_EMAIL: z.string().email().default('admin@krikbuzz.live'),
  ADMIN_PASSWORD: z
    .string()
    .optional()
    .default(process.env.NODE_ENV === 'test' ? 'TestAdminPass_Only!' : ''),
  DEMO_FAN_EMAIL: z.string().email().default('fan@krikbuzz.live'),
  DEMO_FAN_PASSWORD: z
    .string()
    .optional()
    .default(process.env.NODE_ENV === 'test' ? 'TestFanPass_Only!' : ''),
  CRICKET_API_PROVIDER: z
    .enum(['none', 'auto', 'cricketdata', 'apish', 'sportmonks'])
    .default('auto'),
  CRICKET_API_KEY: z.string().optional().default(''),
  APISH_API_KEY: z.string().optional().default(''),
  APISH_POLL_INTERVAL_MS: z.coerce.number().int().min(15000).max(300000).default(60000),
  APISH_MONTHLY_CREDIT_LIMIT: z.coerce.number().int().min(10).max(1000000).default(900),
  SPORTMONKS_API_TOKEN: z.string().optional().default(''),
  CRICKET_POLL_INTERVAL_MS: z.coerce.number().int().min(15000).max(300000).default(45000),
  CRICKET_DAILY_HIT_LIMIT: z.coerce.number().int().min(10).max(1000000).default(90),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

if (
  parsed.data.NODE_ENV === 'production' &&
  parsed.data.JWT_SECRET.startsWith('dev-only-')
) {
  console.error('FATAL: JWT_SECRET must be explicitly configured in production.');
  process.exit(1);
}

export const env = parsed.data;
