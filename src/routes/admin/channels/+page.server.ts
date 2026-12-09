import { fail, redirect } from '@sveltejs/kit';
import type { ChannelDefaultInput } from '$lib/channels';
import { isValidYoutubeChannelId, normalizeYoutubeChannelId } from '$lib/channels';
import { resolveAdminSession } from '$lib/server/auth';
import { SESSION_COOKIE_NAME } from '$lib/server/auth-policy';
import {
  ChannelError,
  listChannels,
  registerChannel,
  setChannelEnabled,
  updateChannelDefaults,
} from '$lib/server/channels';
import { listTags } from '$lib/server/taxonomy';
import type { TagKind } from '$lib/taxonomy';
import type { Actions, PageServerLoad } from './$types';

const tagKinds: TagKind[] = ['body_focus', 'discipline', 'experience_level', 'equipment'];
const youtubeChannelIdField = 'register-youtube-channel-id';
const displayNameField = 'register-display-name';
const notices: Record<string, string> = {
  disabled: 'Channel disabled. Its published routines were unpublished.',
  'already-disabled': 'Channel is already disabled.',
  enabled: 'Channel enabled. Existing routines stay unpublished until review.',
  'already-enabled': 'Channel is already enabled.',
};

function readString(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

function readDefaults(form: FormData): ChannelDefaultInput[] {
  return tagKinds.flatMap((kind) =>
    form
      .getAll(kind)
      .filter((value): value is string => typeof value === 'string')
      .map((tagId) => ({ kind, tagId })),
  );
}

export const load: PageServerLoad = async ({ locals, url }) => ({
  channels: await listChannels(locals.databaseUrl, locals.databaseSsl),
  tags: await listTags(locals.databaseUrl, locals.databaseSsl),
  notice: notices[url.searchParams.get('notice') ?? ''] ?? null,
});

export const actions: Actions = {
  register: async ({ request, cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }

    const form = await request.formData();
    const youtubeChannelId = readString(form, 'youtubeChannelId');
    const displayName = readString(form, 'displayName');
    const defaults = readDefaults(form);
    if (!isValidYoutubeChannelId(normalizeYoutubeChannelId(youtubeChannelId))) {
      return fail(400, {
        message: 'Enter a valid YouTube channel ID.',
        fieldId: youtubeChannelIdField,
      });
    }
    if (!displayName.trim()) {
      return fail(400, {
        message: 'Enter a display name.',
        fieldId: displayNameField,
      });
    }

    try {
      await registerChannel(
        locals.databaseUrl,
        { youtubeChannelId, displayName, defaults, actorUserId: session.userId },
        locals.databaseSsl,
      );
    } catch (error) {
      if (error instanceof ChannelError && error.code === 'duplicate') {
        return fail(400, {
          message: 'That YouTube channel is already allowlisted.',
          fieldId: youtubeChannelIdField,
        });
      }
      if (error instanceof ChannelError) {
        return fail(400, {
          message: 'Choose valid default tags for each kind.',
          fieldId: null,
        });
      }
      return fail(400, {
        message: 'The channel could not be saved.',
        fieldId: null,
      });
    }
    redirect(303, '/admin/channels');
  },

  update: async ({ request, cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }

    const form = await request.formData();
    const channelId = readString(form, 'channelId');
    const updatedAt = readString(form, 'updatedAt');
    const defaults = readDefaults(form);
    try {
      await updateChannelDefaults(
        locals.databaseUrl,
        { channelId, defaults, expectedUpdatedAt: updatedAt, actorUserId: session.userId },
        locals.databaseSsl,
      );
    } catch (error) {
      if (error instanceof ChannelError && error.code === 'conflict') {
        return fail(409, {
          message: 'This channel was changed by another administrator. Reload and try again.',
          fieldId: null,
        });
      }
      if (error instanceof ChannelError && error.code === 'not_found') {
        return fail(400, {
          message: 'The channel could not be found.',
          fieldId: null,
        });
      }
      if (error instanceof ChannelError) {
        return fail(400, {
          message: 'Choose valid default tags for each kind.',
          fieldId: null,
        });
      }
      return fail(400, {
        message: 'The channel could not be updated.',
        fieldId: null,
      });
    }
    redirect(303, '/admin/channels');
  },

  setEnabled: async ({ request, cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }

    const form = await request.formData();
    const channelId = readString(form, 'channelId');
    const enabledValue = readString(form, 'enabled');
    if (enabledValue !== 'true' && enabledValue !== 'false') {
      return fail(400, {
        message: 'The channel status could not be changed.',
        fieldId: null,
      });
    }
    const enabled = enabledValue === 'true';
    let notice = '';
    try {
      const result = await setChannelEnabled(
        locals.databaseUrl,
        { channelId, enabled, actorUserId: session.userId },
        locals.databaseSsl,
      );
      const noticeState = enabled ? 'enabled' : 'disabled';
      notice = result.changed ? noticeState : `already-${noticeState}`;
    } catch (error) {
      if (error instanceof ChannelError && error.code === 'not_found') {
        return fail(400, {
          message: 'The channel could not be found.',
          fieldId: null,
        });
      }
      if (error instanceof ChannelError) {
        return fail(400, {
          message: 'The channel status could not be changed.',
          fieldId: null,
        });
      }
      return fail(400, {
        message: 'The channel status could not be changed.',
        fieldId: null,
      });
    }
    redirect(303, `/admin/channels?notice=${notice}`);
  },
};
