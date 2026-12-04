import { describe, expect, it } from 'vitest';
import {
  GENERIC_LOGIN_ERROR,
  LOGIN_FAILURE_LIMIT,
  LOGIN_WINDOW_SECONDS,
  SESSION_TTL_SECONDS,
  SESSION_UPDATE_AGE_SECONDS,
  loginThrottleKey,
  sessionCookieAttributes,
} from './auth-policy';

describe('authentication policy constants', () => {
  it('uses a twelve-hour session lifetime', () => {
    expect(SESSION_TTL_SECONDS).toBe(43200);
  });

  it('allows five failed sign-ins per fifteen-minute window', () => {
    expect(LOGIN_FAILURE_LIMIT).toBe(5);
    expect(LOGIN_WINDOW_SECONDS).toBe(900);
  });

  it('uses one non-empty generic sign-in message', () => {
    expect(typeof GENERIC_LOGIN_ERROR).toBe('string');
    expect(GENERIC_LOGIN_ERROR.trim().length).toBeGreaterThan(0);
  });
});

describe('session cookie attributes', () => {
  it('returns the complete cookie policy for a local http origin', () => {
    expect(sessionCookieAttributes('http://127.0.0.1:4173')).toEqual({
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: 43200,
      secure: false,
    });
  });

  it('marks the cookie secure for an https origin', () => {
    expect(sessionCookieAttributes('https://admin.example.test')).toEqual({
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: 43200,
      secure: true,
    });
  });

  it('does not mark the cookie secure for another scheme', () => {
    expect(sessionCookieAttributes('ftp://admin.example.test').secure).toBe(false);
  });
});

describe('login throttle keys', () => {
  it('normalises email case and surrounding whitespace', () => {
    const mixedCase = loginThrottleKey('  Admin@Example.COM  ', '203.0.113.7');
    const lowerCase = loginThrottleKey('admin@example.com', '203.0.113.7');

    expect(mixedCase).toBe(lowerCase);
  });

  it('combines the normalised email with the client address', () => {
    const key = loginThrottleKey('  Admin@Example.COM  ', '203.0.113.7');

    expect(key).toContain('admin@example.com');
    expect(key).toContain('203.0.113.7');
  });

  it('separates the same account on different client addresses', () => {
    const firstAddress = loginThrottleKey('admin@example.com', '203.0.113.7');
    const secondAddress = loginThrottleKey('admin@example.com', '203.0.113.8');

    expect(firstAddress).not.toBe(secondAddress);
  });

  it('separates different accounts on the same client address', () => {
    const firstAccount = loginThrottleKey('first@example.com', '203.0.113.7');
    const secondAccount = loginThrottleKey('second@example.com', '203.0.113.7');

    expect(firstAccount).not.toBe(secondAccount);
  });
});

describe('Better Auth session configuration values', () => {
  it('sets both expiry and refresh age to twelve hours', () => {
    expect(SESSION_UPDATE_AGE_SECONDS).toBe(43200);
    expect(SESSION_TTL_SECONDS).toBe(SESSION_UPDATE_AGE_SECONDS);
  });
});
