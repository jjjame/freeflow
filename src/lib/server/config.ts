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
  sentryDsn?: string;
}

export function loadConfig(
  role: ConfigRole,
  env: Record<string, string | undefined>,
): RuntimeConfig {
  throw new Error('not implemented');
}
