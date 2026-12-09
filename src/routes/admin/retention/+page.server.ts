import { fail, redirect } from '@sveltejs/kit';
import { resolveAdminSession } from '$lib/server/auth';
import { SESSION_COOKIE_NAME } from '$lib/server/auth-policy';
import {
  deleteAdminData,
  exportAdminData,
  listRecentRetentionAudit,
  previewRetention,
  runRetentionPurge,
  verifyRetentionBoundaries,
} from '$lib/server/retention';
import type { Actions, PageServerLoad } from './$types';

function readString(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

function requestTarget(form: FormData, prefix: string) {
  const email = readString(form, 'email').trim().toLowerCase();
  const requestReference = readString(form, 'requestReference').trim();
  const confirmed = readString(form, 'confirmed') !== '';
  if (!email) {
    return {
      error: fail(400, {
        message: 'Enter the target administrator email.',
        fieldId: `${prefix}-email`,
      }),
    } as const;
  }
  if (!requestReference) {
    return {
      error: fail(400, {
        message: 'Enter the request reference.',
        fieldId: `${prefix}-reference`,
      }),
    } as const;
  }
  if (!confirmed) {
    return {
      error: fail(400, {
        message: 'Confirm that you verified this request before continuing.',
        fieldId: `${prefix}-confirmed`,
      }),
    } as const;
  }
  return { email, requestReference } as const;
}

export const load: PageServerLoad = async ({ cookies, locals, setHeaders: setResponseHeaders }) => {
  const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
  const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
  if (session.status !== 'authenticated') {
    redirect(303, '/admin/login');
  }
  const preview = await previewRetention(locals.databaseUrl, new Date(), locals.databaseSsl);
  const audit = await listRecentRetentionAudit(locals.databaseUrl, locals.databaseSsl);
  setResponseHeaders({ 'cache-control': 'no-store' });
  return { preview, audit };
};

export const actions: Actions = {
  purge: async ({ cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }
    const result = await runRetentionPurge(
      locals.databaseUrl,
      { now: new Date(), actorUserId: session.userId, trigger: 'admin' },
      locals.databaseSsl,
    );
    return {
      summary: {
        kind: 'purge' as const,
        cutoff: result.cutoff.toISOString(),
        deleted: result.deleted,
        boundaryRetained: result.boundaryRetained,
        newer: result.newer,
        anonymisedAdmins: result.anonymisedAdmins,
        activeAdmins: result.activeAdmins,
      },
    };
  },

  verify: async ({ cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }
    const result = await verifyRetentionBoundaries(
      locals.databaseUrl,
      session.userId,
      locals.databaseSsl,
    );
    return { summary: { kind: 'verification' as const, ...result } };
  },

  export: async ({ request, cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }
    const form = await request.formData();
    const target = requestTarget(form, 'export');
    if ('error' in target) {
      return target.error;
    }
    try {
      const exported = await exportAdminData(
        locals.databaseUrl,
        {
          email: target.email,
          requestReference: target.requestReference,
          actorUserId: session.userId,
        },
        locals.databaseSsl,
      );
      return { summary: { kind: 'export' as const }, exported };
    } catch (error) {
      if (error instanceof Error && /not found|unknown|no admin/i.test(error.message)) {
        return fail(400, { message: 'Admin account not found.', fieldId: 'export-email' });
      }
      return fail(400, {
        message: 'The administrator data could not be exported.',
        fieldId: null,
      });
    }
  },

  delete: async ({ request, cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }
    const form = await request.formData();
    const target = requestTarget(form, 'delete');
    if ('error' in target) {
      return target.error;
    }
    try {
      const deletion = await deleteAdminData(
        locals.databaseUrl,
        {
          email: target.email,
          requestReference: target.requestReference,
          actorUserId: session.userId,
        },
        locals.databaseSsl,
      );
      return { summary: { kind: 'deletion' as const, ...deletion } };
    } catch (error) {
      if (error instanceof Error && /not found|unknown|no admin/i.test(error.message)) {
        return fail(400, { message: 'Admin account not found.', fieldId: 'delete-email' });
      }
      return fail(400, {
        message: 'The administrator data could not be deleted.',
        fieldId: null,
      });
    }
  },
};
