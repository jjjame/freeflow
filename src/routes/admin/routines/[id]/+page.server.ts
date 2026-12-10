import { env } from '$env/dynamic/private';
import { error as httpError, fail, redirect, type Cookies } from '@sveltejs/kit';
import { ReviewError } from '$lib/review';
import { resolveAdminSession } from '$lib/server/auth';
import { SESSION_COOKIE_NAME } from '$lib/server/auth-policy';
import type { DatabaseSslMode } from '$lib/server/config';
import {
  getReviewRoutine,
  publishRoutine,
  saveReviewRoutine,
  setGeneralDaily,
  unpublishRoutine,
} from '$lib/server/review';
import {
  checkRoutineSource,
  isSourceCheckConfigured,
  resolveSourceCheckClient,
  SourceCheckError,
} from '$lib/server/source-check';
import {
  applyRoutineTagProposals,
  dismissRoutineTagProposals,
  listRoutineTagProposals,
  suggestRoutineTagProposals,
} from '$lib/server/tag-proposals';
import { listTags } from '$lib/server/taxonomy';
import type { TagKind } from '$lib/taxonomy';
import type { Actions, PageServerLoad } from './$types';

const tagKinds: TagKind[] = ['body_focus', 'discipline', 'experience_level', 'equipment'];
const titleField = 'editorial-title';
const conflictMessage = 'This routine was changed by another administrator. Reload and try again.';
const missingTitleMessage = 'Enter an editorial title.';
const blockedPublicationMessage =
  'Publication blocked. Resolve the listed requirements and try again.';
const invalidTagMessage = 'Choose valid editorial tags.';
const sourceCheckFailureMessage = 'The source check failed. Source availability is unchanged.';
const sourceCheckUnavailableMessage = 'The source check could not be started.';

function readString(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

function readVersion(form: FormData): number {
  const version = Number(readString(form, 'version'));
  return Number.isInteger(version) ? version : 0;
}

function readTagIds(form: FormData): string[] {
  return tagKinds.flatMap((kind) =>
    form.getAll(kind).filter((value): value is string => typeof value === 'string'),
  );
}

function readProposalIds(form: FormData): string[] {
  return form.getAll('proposalId').filter((value): value is string => typeof value === 'string');
}

async function requireSession(cookies: Cookies, databaseUrl: string, databaseSsl: DatabaseSslMode) {
  const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
  const session = await resolveAdminSession(databaseUrl, token, databaseSsl);
  if (session.status !== 'authenticated') {
    redirect(303, '/admin/login');
  }
  return session;
}

function failure(error: unknown) {
  if (error instanceof ReviewError) {
    if (error.code === 'conflict') {
      return fail(409, { message: conflictMessage, fieldId: null, issues: [] });
    }
    if (error.code === 'not_found') {
      return fail(404, {
        message: 'The routine could not be found.',
        fieldId: null,
        issues: [],
      });
    }
    if (error.code === 'validation') {
      if (error.issues.includes('missing_title')) {
        return fail(400, {
          message: missingTitleMessage,
          fieldId: titleField,
          issues: error.issues,
        });
      }
      return fail(400, {
        message: blockedPublicationMessage,
        fieldId: null,
        issues: error.issues,
      });
    }
  }
  return fail(400, { message: invalidTagMessage, fieldId: null, issues: [] });
}

export const load: PageServerLoad = async ({ locals, params }) => {
  const routine = await getReviewRoutine(locals.databaseUrl, params.id, locals.databaseSsl);
  if (!routine) {
    httpError(404, 'Routine not found');
  }
  return {
    routine,
    tags: await listTags(locals.databaseUrl, locals.databaseSsl),
    proposals: await listRoutineTagProposals(locals.databaseUrl, params.id, locals.databaseSsl),
    sourceCheckAvailable: isSourceCheckConfigured(env),
  };
};

export const actions: Actions = {
  save: async ({ request, cookies, locals, params }) => {
    const session = await requireSession(cookies, locals.databaseUrl, locals.databaseSsl);
    const form = await request.formData();
    try {
      await saveReviewRoutine(
        locals.databaseUrl,
        {
          routineId: params.id,
          expectedVersion: readVersion(form),
          title: readString(form, 'title'),
          tagIds: readTagIds(form),
          actorUserId: session.userId,
        },
        locals.databaseSsl,
      );
    } catch (error) {
      return failure(error);
    }
    redirect(303, `/admin/routines/${params.id}`);
  },

  publish: async ({ request, cookies, locals, params }) => {
    const session = await requireSession(cookies, locals.databaseUrl, locals.databaseSsl);
    const form = await request.formData();
    try {
      await publishRoutine(
        locals.databaseUrl,
        {
          routineId: params.id,
          expectedVersion: readVersion(form),
          title: readString(form, 'title'),
          tagIds: readTagIds(form),
          actorUserId: session.userId,
        },
        locals.databaseSsl,
      );
    } catch (error) {
      return failure(error);
    }
    redirect(303, `/admin/routines/${params.id}`);
  },

  unpublish: async ({ request, cookies, locals, params }) => {
    const session = await requireSession(cookies, locals.databaseUrl, locals.databaseSsl);
    const form = await request.formData();
    try {
      await unpublishRoutine(
        locals.databaseUrl,
        {
          routineId: params.id,
          expectedVersion: readVersion(form),
          actorUserId: session.userId,
        },
        locals.databaseSsl,
      );
    } catch (error) {
      return failure(error);
    }
    redirect(303, `/admin/routines/${params.id}`);
  },

  generalPool: async ({ request, cookies, locals, params }) => {
    const session = await requireSession(cookies, locals.databaseUrl, locals.databaseSsl);
    const form = await request.formData();
    try {
      await setGeneralDaily(
        locals.databaseUrl,
        {
          routineId: params.id,
          expectedVersion: readVersion(form),
          generalDaily: form.get('generalDaily') === 'true',
          actorUserId: session.userId,
        },
        locals.databaseSsl,
      );
    } catch (error) {
      return failure(error);
    }
    redirect(303, `/admin/routines/${params.id}`);
  },

  suggest: async ({ cookies, locals, params }) => {
    const session = await requireSession(cookies, locals.databaseUrl, locals.databaseSsl);
    try {
      await suggestRoutineTagProposals(
        locals.databaseUrl,
        { routineId: params.id, actorUserId: session.userId },
        locals.databaseSsl,
      );
    } catch (error) {
      return failure(error);
    }
    redirect(303, `/admin/routines/${params.id}`);
  },

  apply: async ({ request, cookies, locals, params }) => {
    const session = await requireSession(cookies, locals.databaseUrl, locals.databaseSsl);
    const form = await request.formData();
    try {
      await applyRoutineTagProposals(
        locals.databaseUrl,
        {
          routineId: params.id,
          expectedVersion: readVersion(form),
          proposalIds: readProposalIds(form),
          actorUserId: session.userId,
        },
        locals.databaseSsl,
      );
    } catch (error) {
      return failure(error);
    }
    redirect(303, `/admin/routines/${params.id}`);
  },

  discard: async ({ request, cookies, locals, params }) => {
    const session = await requireSession(cookies, locals.databaseUrl, locals.databaseSsl);
    const form = await request.formData();
    try {
      await dismissRoutineTagProposals(
        locals.databaseUrl,
        {
          routineId: params.id,
          proposalIds: readProposalIds(form),
          actorUserId: session.userId,
        },
        locals.databaseSsl,
      );
    } catch (error) {
      return failure(error);
    }
    redirect(303, `/admin/routines/${params.id}`);
  },

  sourceCheck: async ({ cookies, locals, params }) => {
    const session = await requireSession(cookies, locals.databaseUrl, locals.databaseSsl);
    const client = resolveSourceCheckClient({ env });
    if (!client) {
      return fail(400, {
        message: sourceCheckUnavailableMessage,
        fieldId: null,
        issues: [],
      });
    }
    try {
      const outcome = await checkRoutineSource({
        databaseUrl: locals.databaseUrl,
        databaseSsl: locals.databaseSsl,
        routineId: params.id,
        client,
        actorUserId: session.userId,
      });
      if (outcome.outcome === 'unknown') {
        return fail(400, {
          message: sourceCheckFailureMessage,
          fieldId: null,
          issues: [],
        });
      }
    } catch (error) {
      if (error instanceof SourceCheckError) {
        if (error.code === 'not_found') {
          return fail(404, {
            message: 'The routine could not be found.',
            fieldId: null,
            issues: [],
          });
        }
        return fail(403, {
          message: 'You are not allowed to run this source check.',
          fieldId: null,
          issues: [],
        });
      }
      throw error;
    }
    redirect(303, `/admin/routines/${params.id}`);
  },
};
