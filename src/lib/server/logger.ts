export type LoggerRole = 'web' | 'migrate' | 'seed' | 'jobs' | 'sync';

export type LogSink = (record: Record<string, unknown>) => void | Promise<void>;

export interface LoggerOptions {
  role: LoggerRole;
  identifier: string;
  sink?: LogSink;
}

export interface Logger {
  info(event: string, fields?: Record<string, unknown>): void;
  warn(event: string, fields?: Record<string, unknown>): void;
  error(event: string, error: unknown, fields?: Record<string, unknown>): void;
}

export function createLogger(options: LoggerOptions): Logger {
  throw new Error('not implemented');
}
