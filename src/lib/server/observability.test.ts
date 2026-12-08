import { error, redirect } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import {
  buildRequestLog,
  createRequestId,
  isAdminAuthorizationDenial,
  shouldCaptureException,
  type RequestLogInput,
} from './observability';

function thrownHttpError(status: number, message: string): unknown {
  try {
    error(status, message);
  } catch (thrown) {
    return thrown;
  }
  throw new Error('Expected the HttpError helper to throw');
}

function thrownRedirect(location: string): unknown {
  try {
    redirect(303, location);
  } catch (thrown) {
    return thrown;
  }
  throw new Error('Expected the redirect helper to throw');
}

describe('request identifiers', () => {
  it('creates a canonical UUID request identifier', () => {
    const requestId = createRequestId();

    expect(requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });
});

describe('request log records', () => {
  it('returns only the documented request fields and preserves the route id', () => {
    const record = buildRequestLog({
      requestId: 'request-123',
      method: 'GET',
      routeId: '/(app)/routines/[id]',
      status: 200,
      durationMs: 18,
    });

    expect(record).toEqual({
      event: 'http.request',
      requestId: 'request-123',
      method: 'GET',
      routeId: '/(app)/routines/[id]',
      status: 200,
      durationMs: 18,
    });
  });

  it('never includes a URL, query, headers, cookies or user agent', () => {
    const record = buildRequestLog({
      requestId: 'request-456',
      method: 'GET',
      routeId: '/(app)/routines',
      status: 200,
      durationMs: 12,
      path: '/routines?q=query-marker',
      url: 'https://example.com/routines?q=query-marker',
      headers: { cookie: 'cookie-marker', authorization: 'authorization-marker' },
      cookies: 'cookie-marker',
      userAgent: 'user-agent-marker',
    } as RequestLogInput);

    expect(record).toEqual({
      event: 'http.request',
      requestId: 'request-456',
      method: 'GET',
      routeId: '/(app)/routines',
      status: 200,
      durationMs: 12,
    });
    const serialised = JSON.stringify(record);
    expect(serialised).not.toContain('query-marker');
    expect(serialised).not.toContain('cookie-marker');
    expect(serialised).not.toContain('authorization-marker');
    expect(serialised).not.toContain('user-agent-marker');
    expect(serialised).not.toContain('https://');
  });
});

describe('exception capture decisions', () => {
  it.each([
    { name: 'a 400 HttpError', status: 400, error: thrownHttpError(400, 'Bad Request') },
    { name: 'a 404 HttpError', status: 404, error: thrownHttpError(404, 'Not Found') },
    { name: 'a 403 HttpError', status: 403, error: thrownHttpError(403, 'Forbidden') },
  ])('does not capture $name', ({ status, error }) => {
    expect(shouldCaptureException({ status, error })).toBe(false);
  });

  it('does not capture an expected redirect', () => {
    expect(shouldCaptureException({ status: 303, error: thrownRedirect('/admin/login') })).toBe(
      false,
    );
  });

  it.each([
    { name: 'a 500 HttpError', status: 500, error: thrownHttpError(500, 'Server Error') },
    { name: 'a 503 HttpError', status: 503, error: thrownHttpError(503, 'Unavailable') },
    { name: 'a 500 unexpected error', status: 500, error: new Error('database failed') },
    { name: 'a 404 unexpected error', status: 404, error: new Error('unexpected routing failure') },
  ])('captures $name', ({ status, error }) => {
    expect(shouldCaptureException({ status, error })).toBe(true);
  });
});

describe('admin authorization denials', () => {
  it.each([
    { method: 'POST', routeId: '/(admin)/admin/channels' },
    { method: 'PUT', routeId: '/(admin)/admin/routines/[id]' },
    { method: 'PATCH', routeId: '/admin/retention' },
    { method: 'DELETE', routeId: '/admin/imports' },
  ])('recognises a $method admin mutation redirected to the login page', ({ method, routeId }) => {
    expect(
      isAdminAuthorizationDenial({
        method,
        routeId,
        status: 303,
        location: '/admin/login',
      }),
    ).toBe(true);
  });

  it.each([
    { name: 'a GET request', method: 'GET', routeId: '/admin/routines', status: 303 },
    {
      name: 'a different redirect target',
      method: 'POST',
      routeId: '/admin/routines',
      status: 303,
    },
    { name: 'a forbidden response', method: 'POST', routeId: '/admin/routines', status: 403 },
    { name: 'a public request', method: 'POST', routeId: '/routines', status: 303 },
  ])('ignores $name', ({ method, routeId, status }) => {
    expect(
      isAdminAuthorizationDenial({
        method,
        routeId,
        status,
        location: '/admin/routines',
      }),
    ).toBe(false);
  });

  it('requires the redirect location to be the admin login page', () => {
    expect(
      isAdminAuthorizationDenial({
        method: 'POST',
        routeId: '/admin/routines',
        status: 303,
        location: '/admin/routines',
      }),
    ).toBe(false);
    expect(
      isAdminAuthorizationDenial({
        method: 'POST',
        routeId: '/admin/routines',
        status: 303,
        location: '/admin/login',
      }),
    ).toBe(true);
  });
});
