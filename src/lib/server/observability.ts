export interface RequestLogInput {
  requestId: string;
  method: string;
  routeId: string;
  status: number;
  durationMs: number;
}

export interface RequestLog {
  event: 'http.request';
  requestId: string;
  method: string;
  routeId: string;
  status: number;
  durationMs: number;
}

export interface ExceptionDecisionInput {
  status: number;
  error: unknown;
}

export interface AdminAuthorizationDenialInput {
  method: string;
  routeId: string;
  status: number;
  location?: string | null;
}

export function createRequestId(): string {
  throw new Error('not implemented');
}

export function buildRequestLog(input: RequestLogInput): RequestLog {
  void input;
  throw new Error('not implemented');
}

export function shouldCaptureException(input: ExceptionDecisionInput): boolean {
  void input;
  throw new Error('not implemented');
}

export function isAdminAuthorizationDenial(input: AdminAuthorizationDenialInput): boolean {
  void input;
  throw new Error('not implemented');
}
