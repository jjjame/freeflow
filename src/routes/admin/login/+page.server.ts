import { fail, redirect } from '@sveltejs/kit';
import { signInAdmin } from '$lib/server/auth';
import {
  GENERIC_LOGIN_ERROR,
  SESSION_COOKIE_NAME,
  sessionCookieAttributes,
} from '$lib/server/auth-policy';
import type { Actions } from './$types';

export const actions: Actions = {
  default: async ({ request, cookies, locals }) => {
    const form = await request.formData();
    const emailValue = form.get('email');
    const passwordValue = form.get('password');
    const email = typeof emailValue === 'string' ? emailValue.trim() : '';
    const password = typeof passwordValue === 'string' ? passwordValue : '';
    if (!email || !password) {
      return fail(401, { message: GENERIC_LOGIN_ERROR });
    }
    const result = await signInAdmin(
      locals.databaseUrl,
      { email, password },
      {
        clientAddress: locals.clientAddress,
        userAgent: request.headers.get('user-agent'),
      },
      locals.databaseSsl,
    );
    if (result.status === 'throttled') {
      return fail(429, { message: GENERIC_LOGIN_ERROR });
    }
    if (result.status !== 'authenticated') {
      return fail(401, { message: GENERIC_LOGIN_ERROR });
    }
    cookies.set(SESSION_COOKIE_NAME, result.token, {
      ...sessionCookieAttributes(locals.origin),
      sameSite: 'lax',
    });
    redirect(303, '/admin');
  },
};
