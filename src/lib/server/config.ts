import { z } from 'zod';

export type ConfigRole = 'web' | 'migrate' | 'seed' | 'jobs' | 'sync' | 'revision';

export type NodeEnvironment = 'development' | 'test' | 'production';

export type DatabaseSslMode = 'require' | 'disable';

export interface RuntimeConfig {
  role: ConfigRole;
  nodeEnv: NodeEnvironment;
  databaseUrl: string;
  databaseSsl: DatabaseSslMode;
  origin?: string;
  xffDepth?: number;
  protocolHeader: string;
  hostHeader: string;
  addressHeader: string;
  port?: number;
  betterAuthSecret?: string;
  youtubeApiKey?: string;
  youtubeApiBaseUrl?: string;
  sentryDsn?: string;
}

export class ConfigError extends Error {
  constructor(settings: string[]) {
    super(`Invalid configuration: ${[...new Set(settings)].join(', ')}`);
    this.name = 'ConfigError';
  }
}

const localDatabaseUrl = 'postgres://freeflow:freeflow@127.0.0.1:5432/freeflow';
const localOrigin = 'http://localhost:5173';
const officialYoutubeApiBaseUrl = 'https://www.googleapis.com/youtube/v3';
const defaultProtocolHeader = 'x-forwarded-proto';
const defaultHostHeader = 'x-forwarded-host';
const defaultAddressHeader = 'x-forwarded-for';
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const tlsOverrideParameters = new Set([
  'sslmode',
  'ssl',
  'sslcert',
  'sslkey',
  'sslrootcert',
  'uselibpqcompat',
]);

type Environment = Record<string, string | undefined>;
type Issues = Set<string>;

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isLoopbackHost(hostname: string): boolean {
  return loopbackHosts.has(hostname.toLowerCase());
}

function hasTlsOverride(url: URL): boolean {
  return Array.from(url.searchParams.keys()).some((key) =>
    tlsOverrideParameters.has(key.toLowerCase()),
  );
}

function isCanonicalOrigin(url: URL): boolean {
  return (
    url.hostname !== '' &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '' &&
    url.username === '' &&
    url.password === ''
  );
}

const nonBlankSchema = z.string().trim().min(1);

const postgresUrlSchema = nonBlankSchema.refine((value) => {
  const url = parseUrl(value);
  return (
    url !== null &&
    (url.protocol === 'postgres:' || url.protocol === 'postgresql:') &&
    url.hostname !== '' &&
    !hasTlsOverride(url)
  );
});

const remotePostgresUrlSchema = postgresUrlSchema.refine((value) => {
  const url = parseUrl(value);
  return url !== null && !isLoopbackHost(url.hostname);
});

const productionOriginSchema = nonBlankSchema.refine((value) => {
  const url = parseUrl(value);
  return (
    url !== null &&
    isCanonicalOrigin(url) &&
    url.protocol === 'https:' &&
    !isLoopbackHost(url.hostname)
  );
});

const localOriginSchema = nonBlankSchema.refine((value) => {
  const url = parseUrl(value);
  return (
    url !== null &&
    isCanonicalOrigin(url) &&
    (url.protocol === 'http:' || url.protocol === 'https:')
  );
});

const localYoutubeApiBaseUrlSchema = nonBlankSchema.refine((value) => {
  const url = parseUrl(value);
  return (
    url !== null && (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== ''
  );
});

const officialYoutubeApiBaseUrlSchema = nonBlankSchema.refine((value) => {
  const url = parseUrl(value);
  return (
    url !== null &&
    url.protocol === 'https:' &&
    url.hostname === 'www.googleapis.com' &&
    url.pathname.replace(/\/+$/, '') === '/youtube/v3'
  );
});

const databaseSslSchema = z.enum(['require', 'disable']);

const positiveIntegerSchema = z
  .string()
  .trim()
  .regex(/^\d+$/)
  .transform(Number)
  .refine((value) => value >= 1);

const portSchema = z
  .string()
  .trim()
  .regex(/^\d+$/)
  .transform(Number)
  .refine((value) => value >= 1 && value <= 65535);

const headerSchema = z.string().trim().min(1);

const nodeEnvironmentSchema = z.enum(['development', 'test', 'production']);

function parseSetting<T>(
  issues: Issues,
  setting: string,
  value: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): T | undefined {
  const result = schema.safeParse(value);
  if (!result.success) {
    issues.add(setting);
    return undefined;
  }
  return result.data;
}

function requiredSetting<T>(
  issues: Issues,
  setting: string,
  value: string | undefined,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): T | undefined {
  if (value === undefined || value.trim() === '') {
    issues.add(setting);
    return undefined;
  }
  return parseSetting(issues, setting, value, schema);
}

function optionalSetting<T>(
  issues: Issues,
  setting: string,
  value: string | undefined,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): T | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  return parseSetting(issues, setting, value, schema);
}

function optionalNonBlankSetting<T>(
  issues: Issues,
  setting: string,
  value: string | undefined,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): T | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value.trim() === '') {
    issues.add(setting);
    return undefined;
  }
  return parseSetting(issues, setting, value, schema);
}

function settingOrDefault<T>(
  issues: Issues,
  setting: string,
  value: string | undefined,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  fallback: T,
): T {
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  return parseSetting(issues, setting, value, schema) ?? fallback;
}

function resolveNodeEnvironment(issues: Issues, value: string | undefined): NodeEnvironment {
  if (value === undefined) {
    return 'development';
  }
  if (value.trim() === '') {
    issues.add('NODE_ENV');
    return 'development';
  }
  const parsed = nodeEnvironmentSchema.safeParse(value);
  if (!parsed.success) {
    issues.add('NODE_ENV');
    return 'development';
  }
  return parsed.data;
}

function resolveDatabaseUrl(
  issues: Issues,
  value: string | undefined,
  nodeEnv: NodeEnvironment,
): string | undefined {
  if (nodeEnv === 'development') {
    if (value === undefined || value.trim() === '') {
      return localDatabaseUrl;
    }
    return parseSetting(issues, 'DATABASE_URL', value, postgresUrlSchema);
  }
  return requiredSetting(
    issues,
    'DATABASE_URL',
    value,
    nodeEnv === 'production' ? remotePostgresUrlSchema : postgresUrlSchema,
  );
}

function resolveDatabaseSsl(
  issues: Issues,
  value: string | undefined,
  nodeEnv: NodeEnvironment,
): DatabaseSslMode {
  if (nodeEnv === 'production') {
    return requiredSetting(issues, 'DATABASE_SSL', value, databaseSslSchema) ?? 'disable';
  }
  if (value === undefined || value.trim() === '') {
    return 'disable';
  }
  return parseSetting(issues, 'DATABASE_SSL', value, databaseSslSchema) ?? 'disable';
}

export function loadConfig(role: ConfigRole, env: Environment): RuntimeConfig {
  const issues: Issues = new Set();
  const nodeEnv = resolveNodeEnvironment(issues, env.NODE_ENV);
  const databaseUrl = resolveDatabaseUrl(issues, env.DATABASE_URL, nodeEnv);
  const databaseSsl = resolveDatabaseSsl(issues, env.DATABASE_SSL, nodeEnv);
  const betterAuthSecret =
    role === 'web' && nodeEnv === 'production'
      ? requiredSetting(issues, 'BETTER_AUTH_SECRET', env.BETTER_AUTH_SECRET, nonBlankSchema)
      : optionalSetting(issues, 'BETTER_AUTH_SECRET', env.BETTER_AUTH_SECRET, nonBlankSchema);
  const sentryDsn = optionalSetting(issues, 'SENTRY_DSN', env.SENTRY_DSN, nonBlankSchema);
  const youtubeApiKey =
    role === 'sync'
      ? requiredSetting(issues, 'YOUTUBE_API_KEY', env.YOUTUBE_API_KEY, nonBlankSchema)
      : role === 'web'
        ? optionalSetting(issues, 'YOUTUBE_API_KEY', env.YOUTUBE_API_KEY, nonBlankSchema)
        : undefined;
  let youtubeApiBaseUrl: string | undefined;
  if (role === 'sync' || role === 'web') {
    const youtubeApiBaseUrlSchema =
      nodeEnv === 'production' ? officialYoutubeApiBaseUrlSchema : localYoutubeApiBaseUrlSchema;
    youtubeApiBaseUrl = settingOrDefault(
      issues,
      'YOUTUBE_API_BASE_URL',
      env.YOUTUBE_API_BASE_URL,
      youtubeApiBaseUrlSchema,
      officialYoutubeApiBaseUrl,
    );
  }

  let origin: string | undefined;
  let xffDepth: number | undefined;
  let port: number | undefined;
  let protocolHeader = defaultProtocolHeader;
  let hostHeader = defaultHostHeader;
  let addressHeader = defaultAddressHeader;

  if (role === 'web') {
    const resolvedOrigin =
      nodeEnv === 'production'
        ? requiredSetting(issues, 'ORIGIN', env.ORIGIN, productionOriginSchema)
        : settingOrDefault(issues, 'ORIGIN', env.ORIGIN, localOriginSchema, localOrigin);
    origin = resolvedOrigin ? new URL(resolvedOrigin).origin : undefined;
    xffDepth =
      nodeEnv === 'production'
        ? requiredSetting(issues, 'XFF_DEPTH', env.XFF_DEPTH, positiveIntegerSchema)
        : settingOrDefault(issues, 'XFF_DEPTH', env.XFF_DEPTH, positiveIntegerSchema, 1);
    port = optionalNonBlankSetting(issues, 'PORT', env.PORT, portSchema);
    protocolHeader =
      optionalNonBlankSetting(issues, 'PROTOCOL_HEADER', env.PROTOCOL_HEADER, headerSchema) ??
      defaultProtocolHeader;
    hostHeader =
      optionalNonBlankSetting(issues, 'HOST_HEADER', env.HOST_HEADER, headerSchema) ??
      defaultHostHeader;
    addressHeader =
      optionalNonBlankSetting(issues, 'ADDRESS_HEADER', env.ADDRESS_HEADER, headerSchema) ??
      defaultAddressHeader;
  }

  if (issues.size > 0) {
    throw new ConfigError([...issues]);
  }

  return {
    role,
    nodeEnv,
    databaseUrl: databaseUrl as string,
    databaseSsl,
    origin,
    xffDepth,
    protocolHeader,
    hostHeader,
    addressHeader,
    port,
    betterAuthSecret,
    youtubeApiKey,
    youtubeApiBaseUrl,
    sentryDsn,
  };
}
