import { redirect } from '@sveltejs/kit';
import { signOutAdmin } from '$lib/server/auth';
import { SESSION_COOKIE_NAME } from '$lib/server/auth-policy';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies, locals }) => {
  const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
  await signOutAdmin(locals.databaseUrl, token, locals.databaseSsl);
  cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
  redirect(303, '/admin/login');
};
