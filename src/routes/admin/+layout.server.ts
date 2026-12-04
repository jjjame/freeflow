import { redirect } from '@sveltejs/kit';
import { SESSION_COOKIE_NAME } from '$lib/server/auth-policy';
import { resolveAdminSession } from '$lib/server/auth';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ cookies, locals, url }) => {
  const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
  const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
  if (url.pathname === '/admin/login') {
    return { admin: session.status === 'authenticated' ? session : null };
  }
  if (session.status !== 'authenticated') {
    redirect(303, '/admin/login');
  }
  return { admin: session };
};
