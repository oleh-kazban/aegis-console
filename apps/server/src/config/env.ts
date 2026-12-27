import path from 'node:path';
import { z } from 'zod';

import { parseTrustProxy } from './trust-proxy';

/** Deny-list entries only: these values are rejected, never used. */
export const FORMER_PUBLIC_SESSION_SECRETS: readonly string[] = [
  'super-secret-dev-session-key-32-chars-long',
  'dev-insecure-secret-change-me-in-production-min-32-chars',
];

export const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  CORS_ORIGIN: z.string().default('http://localhost:4200,http://127.0.0.1:4200'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  SESSION_SECRET: z.preprocess(
    value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .min(32, 'SESSION_SECRET must be at least 32 characters')
      .refine(value => !FORMER_PUBLIC_SESSION_SECRETS.includes(value), {
        error: 'SESSION_SECRET must not be a former public value',
      })
      .optional(),
  ),
  DSM_DATA_DIR: z
    .preprocess(
      value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().trim().min(1).default('manager-data'),
    )
    .transform(value => path.resolve(value)),
  // Folder of the built web app. Unset: see `resolveWebDir`.
  DSM_WEB_DIR: z.preprocess(
    value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .trim()
      .transform(value => path.resolve(value))
      .optional(),
  ),
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((value, ctx): boolean | string => {
      try {
        return parseTrustProxy(value);
      } catch (error) {
        ctx.addIssue({ code: 'custom', message: (error as Error).message });
        return z.NEVER;
      }
    }),
  // Pause between two readiness checks of a starting server (DSM-00191, DSM-00365).
  DSM_SERVER_READY_POLL_MS: z.coerce.number().int().min(100).default(2_000),
  DSM_SERVER_POLL_INTERVAL_MS: z.coerce.number().int().min(250).default(5_000),
  // Watchdog after RCON #shutdown before the DayZ process is force-killed (DSM-00163).
  DSM_SERVER_STOP_TIMEOUT_MS: z.coerce.number().int().min(1_000).default(60_000),
});

export type EnvConfig = z.infer<typeof envSchema>;

const REMOVED_VARIABLES = ['DATABASE_PATH', 'DSM_BACKUP_DIR'] as const;

export function loadEnv(env: Record<string, string | undefined> = process.env): EnvConfig {
  const removed = REMOVED_VARIABLES.filter(name => env[name]?.trim()).map(
    name =>
      `${name} is no longer supported. Use DSM_DATA_DIR (the folder that holds the database, keys, setup file and config backups).`,
  );
  if (removed.length > 0) {
    throw new Error(removed.join('\n'));
  }
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const errorDetails = result.error.issues
      .map(issue => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${errorDetails}`);
  }

  return result.data;
}
