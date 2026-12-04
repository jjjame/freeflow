import { randomBytes } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import { SESSION_TTL_SECONDS, SESSION_UPDATE_AGE_SECONDS } from './auth-policy';
import { getSharedPool } from './db/pool';
import { accounts, sessions, users, verifications } from './db/schema';

type DatabaseSsl = 'require' | 'disable';

const instances = new Map<string, ReturnType<typeof betterAuth>>();
const fallbackSecret = `freeflow-development-${randomBytes(32).toString('hex')}`;

function resolveSecret(): string {
  const configured = process.env.BETTER_AUTH_SECRET?.trim();
  return configured ? configured : fallbackSecret;
}

export function getAuth(
  databaseUrl: string,
  databaseSsl: DatabaseSsl = 'disable',
  origin?: string,
) {
  const baseUrl = origin ?? process.env.ORIGIN ?? 'http://localhost:5173';
  const key = `${databaseSsl}|${databaseUrl}|${baseUrl}`;
  const existing = instances.get(key);
  if (existing) {
    return existing;
  }
  const db = drizzle(getSharedPool({ role: 'web', databaseUrl, databaseSsl }));
  const auth = betterAuth({
    secret: resolveSecret(),
    baseURL: baseUrl,
    trustedOrigins: [baseUrl],
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { users, sessions, accounts, verifications },
      usePlural: true,
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: false,
    },
    session: {
      expiresIn: SESSION_TTL_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    rateLimit: { enabled: false },
    advanced: { useSecureCookies: baseUrl.startsWith('https:') },
  });
  instances.set(key, auth);
  return auth;
}
