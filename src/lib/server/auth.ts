export interface AdminSignInCredentials {
  email: string;
  password: string;
}

export interface AdminSignInContext {
  clientAddress: string;
  userAgent?: string | null;
}

export type AdminSignInResult =
  | { status: 'authenticated'; userId: string; sessionId: string; token: string }
  | { status: 'invalid' }
  | { status: 'throttled' };

export type AdminSessionResult =
  | { status: 'authenticated'; userId: string; email: string; sessionId: string }
  | { status: 'anonymous' };

export async function signInAdmin(
  databaseUrl: string,
  credentials: AdminSignInCredentials,
  context: AdminSignInContext,
): Promise<AdminSignInResult> {
  throw new Error('not implemented');
}

export async function resolveAdminSession(
  databaseUrl: string,
  token: string,
): Promise<AdminSessionResult> {
  throw new Error('not implemented');
}

export async function signOutAdmin(databaseUrl: string, token: string): Promise<void> {
  throw new Error('not implemented');
}
