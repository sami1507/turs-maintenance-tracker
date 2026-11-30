import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const here = dirname(fileURLToPath(import.meta.url));
/** `server/` — works from both `src/` (tsx) and `dist/` (compiled). */
export const serverRoot = resolve(here, '..');
export const repoRoot = resolve(serverRoot, '..');

// Variables already present in the environment win over the .env file.
const envFile = resolve(repoRoot, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const flag = z.enum(['true', 'false']).transform((v) => v === 'true');

const timeZone = z.string().refine(
  (tz) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  },
  { message: 'must be a valid IANA time zone, e.g. Asia/Jerusalem' },
);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1).optional(),
  TEST_DATABASE_URL: z.string().min(1).optional(),
  PLANT_TZ: timeZone.default('Asia/Jerusalem'),
  SESSION_TTL_HOURS: z.coerce.number().positive().max(720).default(12),
  DEMO_MODE: flag.default(false),
  SEED_PASSWORD: z.string().min(8).default('turs-demo-pass'),
  SEED_LOCALE: z.enum(['ar', 'en']).default('ar'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
}
const env = parsed.data;

// Tests must never touch the development database.
const databaseUrl = env.NODE_ENV === 'test' ? env.TEST_DATABASE_URL : env.DATABASE_URL;
if (!databaseUrl) {
  const name = env.NODE_ENV === 'test' ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
  throw new Error(`${name} is not set. Copy .env.example to .env and adjust it.`);
}

export const config = {
  env: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  port: env.PORT,
  databaseUrl,
  plantTz: env.PLANT_TZ,
  sessionTtlHours: env.SESSION_TTL_HOURS,
  demoMode: env.DEMO_MODE,
  seedPassword: env.SEED_PASSWORD,
  seedLocale: env.SEED_LOCALE,
} as const;
