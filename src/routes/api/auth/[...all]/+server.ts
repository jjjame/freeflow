import { getAuth } from '$lib/server/auth-instance';
import type { RequestHandler } from './$types';

const handle: RequestHandler = ({ request, locals }) =>
  getAuth(locals.databaseUrl, locals.databaseSsl, locals.origin).handler(request);

export const GET = handle;
export const POST = handle;
