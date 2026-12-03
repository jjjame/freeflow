export interface SecurityHeaderOptions {
  production: boolean;
}

export function buildSecurityHeaders(options: SecurityHeaderOptions): Record<string, string> {
  void options;
  throw new Error('not implemented');
}
