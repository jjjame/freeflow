import { fail, redirect } from '@sveltejs/kit';
import { resolveAdminSession } from '$lib/server/auth';
import { SESSION_COOKIE_NAME } from '$lib/server/auth-policy';
import { listImportRuns } from '$lib/server/import-runs';
import { createLogger } from '$lib/server/logger';
import { countSourceStatuses } from '$lib/server/source-check';
import { backfillRoutineTags } from '$lib/server/tag-proposals';
import type { Actions, PageServerLoad } from './$types';

const backfillFailureMessage = 'The tag backfill could not be completed.';

export const load: PageServerLoad = async ({ locals }) => {
  const logger = createLogger({ role: 'web', identifier: locals.requestId });
  return {
    runs: await listImportRuns(locals.databaseUrl, locals.databaseSsl),
    sourceCounts: await countSourceStatuses(locals.databaseUrl, locals.databaseSsl, logger),
  };
};

export const actions: Actions = {
  backfill: async ({ cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }
    const logger = createLogger({ role: 'web', identifier: locals.requestId });
    try {
      const backfill = await backfillRoutineTags(
        locals.databaseUrl,
        { actorUserId: session.userId, logger },
        locals.databaseSsl,
      );
      return { backfill };
    } catch {
      return fail(500, { backfill: null, message: backfillFailureMessage });
    }
  },
};
