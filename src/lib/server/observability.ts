import { isHttpError, isRedirect } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';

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
  return randomUUID();
}

export function buildRequestLog(input: RequestLogInput): RequestLog {
  return {
    event: 'http.request',
    requestId: input.requestId,
    method: input.method,
    routeId: input.routeId,
    status: input.status,
    durationMs: input.durationMs,
  };
}

export function shouldCaptureException(input: ExceptionDecisionInput): boolean {
  if (isRedirect(input.error)) {
    return false;
  }
  if (isHttpError(input.error)) {
    return input.error.status >= 500;
  }
  return true;
}

export function isAdminAuthorizationDenial(input: AdminAuthorizationDenialInput): boolean {
  if (input.method.toUpperCase() === 'GET') {
    return false;
  }
  if (input.status !== 303) {
    return false;
  }
  if (input.location !== '/admin/login') {
    return false;
  }
  return /(?:^|\/)admin(?:\/|$)/.test(input.routeId);
}
