export const SESSION_TTL_SECONDS = 0;
export const SESSION_UPDATE_AGE_SECONDS = 0;
export const LOGIN_FAILURE_LIMIT = 0;
export const LOGIN_WINDOW_SECONDS = 0;
export const GENERIC_LOGIN_ERROR = '';

export interface SessionCookieAttributes {
  httpOnly: true;
  sameSite: 'Lax';
  path: '/';
  maxAge: number;
  secure: boolean;
}

export function sessionCookieAttributes(origin: string): SessionCookieAttributes {
  throw new Error('not implemented');
}

export function loginThrottleKey(email: string, clientAddress: string): string {
  throw new Error('not implemented');
}
