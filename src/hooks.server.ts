import { env } from '$env/dynamic/private';
import type { Handle } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import { loadConfig } from '$lib/server/config';
import { loadDurationRanges } from '$lib/server/duration-config';
import { createLogger } from '$lib/server/logger';
import { deriveRequestContext } from '$lib/server/proxy';
import { buildSecurityHeaders } from '$lib/server/security-headers';

const config = loadConfig('web', env);
loadDurationRanges();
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

  const nonce = randomBytes(16).toString('base64');
  const response = await resolve(event, {
    transformPageChunk: ({ html }) =>
      html.replace(/<script(?![^>]*\bnonce=)/g, `<script nonce="${nonce}"`),
  });
  const headers = buildSecurityHeaders({
    production: config.nodeEnv === 'production',
    nonce,
  });
  for (const [name, value] of Object.entries(headers)) {
    response.headers.set(name, value);
  }
  return response;
};
