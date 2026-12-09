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

const sensitiveKeys = new Set([
  'databaseurl',
  'password',
  'secret',
  'token',
  'sql',
  'params',
  'preferences',
  'favourites',
  'content',
  'apikey',
  'youtubeapikey',
  'title',
  'description',
  'payload',
]);

function sanitiseString(value: string): string {
  return value.replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted]');
}

function sanitiseValue(value: unknown, key?: string): unknown {
  if (key !== undefined && sensitiveKeys.has(key.toLowerCase())) {
    return '[redacted]';
  }
  if (typeof value === 'string') {
    return sanitiseString(value);
  }
  if (Array.isArray(value)) {
    return value.map((entry) => sanitiseValue(entry));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([entryKey, entryValue]) => [
        entryKey,
        sanitiseValue(entryValue, entryKey),
      ]),
    );
  }
  return value;
}

function sanitiseFields(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, sanitiseValue(value, key)]),
  );
}

function sanitiseError(error: unknown): { name: string; message: string } {
  if (error instanceof Error) {
    return { name: sanitiseString(error.name), message: sanitiseString(error.message) };
  }
  return { name: 'UnknownError', message: sanitiseString(String(error)) };
}

const consoleSink: LogSink = (record) => {
  const line = JSON.stringify(record);
  if (record.level === 'error') {
    console.error(line);
    return;
  }
  if (record.level === 'warn') {
    console.warn(line);
    return;
  }
  console.log(line);
};

function deliver(sink: LogSink, record: Record<string, unknown>): void {
  try {
    const result = sink(record);
    if (typeof result === 'object' && result !== null) {
      result.catch(() => {});
    }
  } catch {
    return;
  }
}

export function createLogger(options: LoggerOptions): Logger {
  const sink = options.sink ?? consoleSink;

  function write(level: string, event: string, fields?: Record<string, unknown>): void {
    const record: Record<string, unknown> = {
      ...sanitiseFields(fields ?? {}),
      timestamp: new Date().toISOString(),
      level,
      event,
      role: options.role,
      identifier: options.identifier,
    };
    deliver(sink, record);
  }

  return {
    info(event, fields) {
      write('info', event, fields);
    },
    warn(event, fields) {
      write('warn', event, fields);
    },
    error(event, error, fields) {
      write('error', event, { ...fields, error: sanitiseError(error) });
    },
  };
}
