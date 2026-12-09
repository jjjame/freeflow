import { env } from '$env/dynamic/private';
import type { Handle, HandleServerError } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import { loadConfig, type RuntimeConfig } from '$lib/server/config';
import { loadDurationRanges } from '$lib/server/duration-config';
import { createLogger } from '$lib/server/logger';
import {
  buildRequestLog,
  createRequestId,
  isAdminAuthorizationDenial,
  shouldCaptureException,
} from '$lib/server/observability';
import { deriveRequestContext } from '$lib/server/proxy';
import { buildSecurityHeaders } from '$lib/server/security-headers';
import { createSentryClient } from '$lib/server/sentry';

const sentry = createSentryClient({
  dsn: env.SENTRY_DSN,
  environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV ?? 'development',
  release: env.RAILWAY_GIT_COMMIT_SHA ?? '',
});

async function loadWebConfig(): Promise<RuntimeConfig> {
  try {
    const config = loadConfig('web', env);
    loadDurationRanges();
    return config;
  } catch (error) {
    sentry.captureException(error, { job: 'startup', reason: 'startup_failed' });
    await sentry.flush();
    throw error;
  }
}

const config = await loadWebConfig();
const logger = createLogger({ role: 'web', identifier: 'web' });

logger.info('web.started', { origin: config.origin });

export const handle: Handle = async ({ event, resolve }) => {
  const context = deriveRequestContext(
    {
      origin: config.origin as string,
      protocolHeader: config.protocolHeader,
      hostHeader: config.hostHeader,
      addressHeader: config.addressHeader,
      xffDepth: config.xffDepth ?? 1,
    },
    event.request.headers,
  );

  event.locals.origin = context.origin;
  event.locals.clientAddress = context.clientAddress;
  event.locals.databaseUrl = config.databaseUrl;
  event.locals.databaseSsl = config.databaseSsl;
  event.locals.youtubeApiKey = config.youtubeApiKey;
  event.locals.youtubeApiBaseUrl = config.youtubeApiBaseUrl;

  const requestId = createRequestId();
  event.locals.requestId = requestId;
  const method = event.request.method;
  const routeId = event.route.id ?? 'unmatched';
  const startedAt = performance.now();
  let status = 500;

  try {
    const nonce = randomBytes(16).toString('base64');
    const response = await resolve(event, {
      transformPageChunk: ({ html }) =>
        html.replace(/<script(?![^>]*\bnonce=)/g, `<script nonce="${nonce}"`),
    });
    status = response.status;
    if (
      isAdminAuthorizationDenial({
        method,
        routeId,
        status,
        location: response.headers.get('location'),
      })
    ) {
      sentry.captureException(new Error('Admin authorization denied'), {
        routeId,
        method,
        status,
        requestId,
      });
    }
    const headers = buildSecurityHeaders({
      production: config.nodeEnv === 'production',
      nonce,
    });
    for (const [name, value] of Object.entries(headers)) {
      response.headers.set(name, value);
    }
    response.headers.set('x-request-id', requestId);
    return response;
  } finally {
    const { event: eventName, ...fields } = buildRequestLog({
      requestId,
      method,
      routeId,
      status,
      durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
    });
    createLogger({ role: 'web', identifier: requestId }).info(eventName, fields);
  }
};

export const handleError: HandleServerError = ({ error, event, status, message }) => {
  const routeId = event.route.id ?? 'unmatched';
  if (!(routeId === '/health/ready' && status === 503)) {
    if (shouldCaptureException({ status, error })) {
      sentry.captureException(error, {
        routeId,
        method: event.request.method,
        status,
        requestId: event.locals.requestId,
        path: event.url.pathname,
      });
    }
  }
  return { message };
};
