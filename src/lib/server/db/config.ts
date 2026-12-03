export const defaultDatabaseUrl = 'postgres://freeflow:freeflow@127.0.0.1:5432/freeflow';

export function databaseUrlFromEnv(): string {
  return process.env.DATABASE_URL ?? defaultDatabaseUrl;
}
