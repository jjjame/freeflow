const loopbackHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function databaseName(pathname: string): string {
  const segments = pathname.split('/').filter((segment) => segment !== '');
  return segments[segments.length - 1] ?? '';
}

export function assertDisposableDatabaseUrl(databaseUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('Refusing a database URL that is not disposable');
  }
  const host = parsed.hostname.toLowerCase();
  const database = databaseName(parsed.pathname);
  if (!loopbackHosts.has(host) && !database.endsWith('_test')) {
    throw new Error(
      'Refusing a shared database; use a loopback host or a database name ending in _test',
    );
  }
}
