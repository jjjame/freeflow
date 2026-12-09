export const SESSION_TTL_SECONDS = 43200;
export const SESSION_UPDATE_AGE_SECONDS = 43200;
export const LOGIN_FAILURE_LIMIT = 5;
export const LOGIN_WINDOW_SECONDS = 900;
export const GENERIC_LOGIN_ERROR = 'Invalid email or password.';
export const SESSION_COOKIE_NAME = 'better-auth.session_token';

export interface SessionCookieAttributes {
  httpOnly: true;
  sameSite: 'Lax';
  path: '/';
  maxAge: number;
  secure: boolean;
}

export function sessionCookieAttributes(origin: string): SessionCookieAttributes {
  return {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
    secure: origin.startsWith('https:'),
  };
}

export function loginThrottleKey(email: string, clientAddress: string): string {
  return `${email.trim().toLowerCase()}|${clientAddress.trim()}`;
}
