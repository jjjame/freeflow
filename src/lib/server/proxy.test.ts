import { describe, expect, it } from 'vitest';
import { deriveRequestContext, type ProxyConfig } from './proxy';

const productionConfig: ProxyConfig = {
  origin: 'https://app.example.com',
  protocolHeader: 'x-forwarded-proto',
  hostHeader: 'x-forwarded-host',
  addressHeader: 'x-forwarded-for',
  xffDepth: 1,
};

function headers(values: Record<string, string>): Headers {
  return new Headers(values);
}

describe('trusted Railway proxy derivation', () => {
  it('derives the canonical origin and client address from the documented headers', () => {
    const context = deriveRequestContext(
      productionConfig,
      headers({
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'app.example.com',
        'x-forwarded-for': '203.0.113.7',
      }),
    );

    expect(context).toMatchObject({
      origin: 'https://app.example.com',
      clientAddress: '203.0.113.7',
    });
    expect(context).not.toHaveProperty('appOrigin');
    expect(context).not.toHaveProperty('APP_ORIGIN');
  });

  it('ignores forwarded headers outside the configured trusted set', () => {
    const context = deriveRequestContext(
      productionConfig,
      headers({
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'app.example.com',
        'x-forwarded-for': '203.0.113.7',
        'x-original-host': 'untrusted-original.example.com',
        'x-real-ip': '198.51.100.10',
        'cf-connecting-ip': '198.51.100.11',
        forwarded: 'for=198.51.100.12;host=untrusted-forwarded.example.com;proto=http',
        'x-forwarded-server': 'untrusted-server.example.com',
        'x-forwarded-port': '8443',
      }),
    );

    expect(context).toMatchObject({
      origin: 'https://app.example.com',
      clientAddress: '203.0.113.7',
    });
  });

  it('keeps the canonical origin when a forwarded host and protocol disagree with it', () => {
    const context = deriveRequestContext(
      productionConfig,
      headers({
        'x-forwarded-proto': 'http',
        'x-forwarded-host': 'untrusted.example.com',
        'x-forwarded-for': '203.0.113.7',
      }),
    );

    expect(context.origin).toBe('https://app.example.com');
  });

  it('uses the configured XFF depth instead of the client-supplied leftmost address', () => {
    const context = deriveRequestContext(
      productionConfig,
      headers({
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'app.example.com',
        'x-forwarded-for': '198.51.100.10, 203.0.113.7, 10.0.0.1',
      }),
    );

    expect(context.clientAddress).toBe('10.0.0.1');
  });

  it('derives the address at a configured depth greater than one', () => {
    const context = deriveRequestContext(
      { ...productionConfig, xffDepth: 2 },
      headers({
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'app.example.com',
        'x-forwarded-for': '198.51.100.10, 203.0.113.7, 10.0.0.1',
      }),
    );

    expect(context.clientAddress).toBe('203.0.113.7');
  });

  it('reads only the configured protocol, host and address headers', () => {
    const context = deriveRequestContext(
      {
        origin: 'https://app.example.com',
        protocolHeader: 'x-edge-proto',
        hostHeader: 'x-edge-host',
        addressHeader: 'x-edge-client',
        xffDepth: 1,
      },
      headers({
        'x-forwarded-proto': 'http',
        'x-forwarded-host': 'untrusted.example.com',
        'x-forwarded-for': '198.51.100.99',
        'x-edge-proto': 'https',
        'x-edge-host': 'app.example.com',
        'x-edge-client': '203.0.113.7',
      }),
    );

    expect(context).toMatchObject({
      origin: 'https://app.example.com',
      clientAddress: '203.0.113.7',
    });
  });
});
