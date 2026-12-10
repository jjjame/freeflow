import { fail, redirect } from '@sveltejs/kit';
import {
  isCanonicalChannelId,
  parseChannelUrlInput,
  parseManualChannelId,
} from '$lib/channel-identity';
import { resolveAdminSession } from '$lib/server/auth';
import { SESSION_COOKIE_NAME } from '$lib/server/auth-policy';
import {
  ChannelDeletionError,
  deleteChannel,
  requestChannelDelete,
} from '$lib/server/channel-deletion';
import {
  ChannelError,
  listChannels,
  registerChannel,
  setChannelEnabled,
  updateChannel,
  type ChannelLookupOutcome,
  type RegisterChannelInput,
} from '$lib/server/channels';
import { resolveChannelLookup, type ChannelLookupTarget } from '$lib/server/channel-lookup';
import { createLogger } from '$lib/server/logger';
import type { Actions, PageServerLoad } from './$types';

const channelInputField = 'register-channel-input';
const manualChannelIdField = 'register-manual-channel-id';
const displayNameField = 'register-display-name';
const manualDisplayNameField = 'register-manual-display-name';
const lookupOutcomes = new Set<ChannelLookupOutcome>(['resolved', 'no_key', 'no_match', 'failed']);
const conflictMessage = 'This channel was changed by another administrator. Reload and try again.';
const notices: Record<string, string> = {
  disabled: 'Channel disabled. Its published routines were unpublished.',
  'already-disabled': 'Channel is already disabled.',
  enabled: 'Channel enabled. Existing routines stay unpublished until review.',
  'already-enabled': 'Channel is already enabled.',
  deleted: 'Channel permanently deleted with its routines and history.',
  absent: 'Channel was already deleted.',
};

function readString(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

function readLookupOutcome(form: FormData, fallback: ChannelLookupOutcome): ChannelLookupOutcome {
  const value = readString(form, 'lookupOutcome');
  return lookupOutcomes.has(value as ChannelLookupOutcome)
    ? (value as ChannelLookupOutcome)
    : fallback;
}

export const load: PageServerLoad = async ({ locals, url }) => ({
  channels: await listChannels(locals.databaseUrl, locals.databaseSsl),
  notice: notices[url.searchParams.get('notice') ?? ''] ?? null,
});

export const actions: Actions = {
  resolve: async ({ request, cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }

    const form = await request.formData();
    const channelInput = readString(form, 'channelInput');
    const failResolve = (
      message: string,
      fieldId: string,
      lookupOutcome: ChannelLookupOutcome = 'no_key',
    ) =>
      fail(400, {
        message,
        fieldId,
        channelInput,
        manualChannelId: '',
        displayName: '',
        lookupOutcome,
      });

    const parsed = parseChannelUrlInput(channelInput);
    if (parsed.status === 'manual-required') {
      return failResolve(
        'That is a channel ID. Add it under Register with a channel ID.',
        channelInputField,
      );
    }
    if (parsed.status !== 'ok') {
      if (parsed.reason === 'empty') {
        return failResolve('Enter a YouTube channel URL or handle.', channelInputField);
      }
      if (parsed.reason === 'malformed') {
        return failResolve(
          'That YouTube channel ID is malformed. Check the URL or register with a channel ID.',
          channelInputField,
        );
      }
      return failResolve(
        'Enter a supported YouTube channel URL or handle, or register with a channel ID.',
        channelInputField,
      );
    }

    if (parsed.target === 'channel-id') {
      return {
        channelInput,
        manualChannelId: '',
        displayName: '',
        youtubeChannelId: parsed.channelId,
        youtubeHandle: null,
        method: 'lookup-single',
        lookupOutcome: 'resolved',
      };
    }

    const target: ChannelLookupTarget =
      parsed.target === 'handle'
        ? { target: 'handle', handle: parsed.handle }
        : parsed.target === 'username'
          ? { target: 'username', username: parsed.username }
          : { target: 'custom', name: parsed.name };

    const logger = createLogger({ role: 'web', identifier: locals.requestId });
    const result = await resolveChannelLookup(target, {
      apiKey: locals.youtubeApiKey,
      baseUrl: locals.youtubeApiBaseUrl,
      logger,
    });

    if (result.status === 'no_match') {
      logger.warn('channel.lookup.manual_fallback', {
        reason: 'no_match',
        source: result.source,
      });
      return failResolve(
        'No YouTube channel matched. Check the URL or handle, or register with a channel ID.',
        channelInputField,
        'no_match',
      );
    }
    if (result.status === 'unavailable') {
      logger.warn('channel.lookup.manual_fallback', {
        reason: result.reason,
        source: result.source,
      });
      return failResolve(
        'YouTube channel lookup is unavailable. Register with a channel ID.',
        channelInputField,
        result.reason === 'missing_key' ? 'no_key' : 'failed',
      );
    }

    if (result.candidates.length === 1) {
      const candidate = result.candidates[0];
      if (!candidate) {
        return failResolve(
          'No YouTube channel matched. Check the URL or handle, or register with a channel ID.',
          channelInputField,
        );
      }
      return {
        channelInput,
        manualChannelId: '',
        displayName: candidate.displayName,
        youtubeChannelId: candidate.channelId,
        youtubeHandle: candidate.handle,
        method: 'lookup-single',
        lookupOutcome: 'resolved',
      };
    }

    return {
      channelInput,
      manualChannelId: '',
      displayName: '',
      candidates: result.candidates,
    };
  },

  choose: async ({ request, cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }

    const form = await request.formData();
    const channelInput = readString(form, 'channelInput');
    const submittedIds = form.getAll('candidateChannelId');
    const submittedNames = form.getAll('candidateDisplayName');
    const channelIds = submittedIds.filter((value): value is string => typeof value === 'string');
    const displayNames = submittedNames.filter(
      (value): value is string => typeof value === 'string',
    );
    const pairedCount = Math.min(channelIds.length, displayNames.length);
    const candidates = channelIds.slice(0, pairedCount).map((channelId, index) => ({
      channelId,
      displayName: displayNames[index] ?? '',
      handle: null,
    }));
    const selectedId = readString(form, 'candidateId');
    const invalidSelection =
      channelIds.length !== submittedIds.length ||
      displayNames.length !== submittedNames.length ||
      channelIds.length !== displayNames.length ||
      channelIds.length === 0 ||
      channelIds.some((channelId) => !isCanonicalChannelId(channelId)) ||
      displayNames.some((displayName) => displayName.trim() === '') ||
      new Set(channelIds).size !== channelIds.length ||
      selectedId === '' ||
      !channelIds.includes(selectedId);

    if (invalidSelection) {
      return fail(400, {
        message: 'Choose exactly one of the matched channels.',
        fieldId: null,
        channelInput,
        manualChannelId: '',
        displayName: '',
        candidates,
      });
    }

    const selectedIndex = channelIds.indexOf(selectedId);
    return {
      channelInput,
      manualChannelId: '',
      displayName: displayNames[selectedIndex] ?? '',
      youtubeChannelId: selectedId,
      youtubeHandle: null,
      method: 'lookup-selected',
      lookupOutcome: 'resolved',
    };
  },

  register: async ({ request, cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }

    const form = await request.formData();
    const channelInput = readString(form, 'channelInput');
    const manualChannelId = readString(form, 'manualChannelId');
    const submittedChannelId = readString(form, 'youtubeChannelId');
    const youtubeHandle = readString(form, 'youtubeHandle') || null;
    const submittedMethod = readString(form, 'method');
    const displayName = readString(form, 'displayName');
    const enabled = readString(form, 'enabled') === 'true';

    const isManual = submittedMethod === 'manual' || manualChannelId.trim() !== '';
    const method: RegisterChannelInput['method'] = isManual
      ? 'manual'
      : submittedMethod === 'lookup-selected'
        ? 'lookup-selected'
        : 'lookup-single';
    const lookupOutcome = readLookupOutcome(form, isManual ? 'no_key' : 'resolved');
    const displayNameFieldId = isManual ? manualDisplayNameField : displayNameField;
    const invalid = (message: string, fieldId: string | null) =>
      fail(400, {
        message,
        fieldId,
        channelInput,
        manualChannelId,
        displayName,
        enabled,
        youtubeChannelId: submittedChannelId,
        youtubeHandle,
        method,
        lookupOutcome,
      });

    const rawChannelId = isManual ? manualChannelId : submittedChannelId;
    const parsedChannelId = parseManualChannelId(rawChannelId);
    if (parsedChannelId.status !== 'ok') {
      return invalid(
        parsedChannelId.reason === 'empty'
          ? 'Enter a YouTube channel ID.'
          : 'Enter a valid YouTube channel ID.',
        isManual ? manualChannelIdField : channelInputField,
      );
    }
    if (!displayName.trim()) {
      return invalid('Enter a display name.', displayNameFieldId);
    }

    try {
      await registerChannel(
        locals.databaseUrl,
        {
          youtubeChannelId: parsedChannelId.channelId,
          youtubeHandle,
          displayName,
          enabled,
          actorUserId: session.userId,
          method,
          lookupOutcome,
        },
        locals.databaseSsl,
      );
    } catch (error) {
      if (error instanceof ChannelError && error.code === 'duplicate') {
        return invalid(
          error.displayName
            ? `That YouTube channel is already allowlisted as ${error.displayName}.`
            : 'That YouTube channel is already allowlisted.',
          isManual ? manualChannelIdField : channelInputField,
        );
      }
      if (error instanceof ChannelError) {
        return invalid('Enter a valid display name.', null);
      }
      return invalid('The channel could not be saved.', null);
    }
    if (method === 'manual') {
      const logger = createLogger({ role: 'web', identifier: locals.requestId });
      logger.info('channel.lookup.manual_fallback', { method: 'manual', outcome: lookupOutcome });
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
    const displayName = readString(form, 'displayName');
    const updatedAt = readString(form, 'updatedAt');
    try {
      await updateChannel(
        locals.databaseUrl,
        { channelId, displayName, expectedUpdatedAt: updatedAt, actorUserId: session.userId },
        locals.databaseSsl,
      );
    } catch (error) {
      if (error instanceof ChannelError && error.code === 'conflict') {
        return fail(409, {
          message: conflictMessage,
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
          message: 'Enter a valid display name.',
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
    const updatedAt = readString(form, 'updatedAt');
    let notice = '';
    try {
      const result = await setChannelEnabled(
        locals.databaseUrl,
        { channelId, enabled, expectedUpdatedAt: updatedAt, actorUserId: session.userId },
        locals.databaseSsl,
      );
      const noticeState = enabled ? 'enabled' : 'disabled';
      notice = result.changed ? noticeState : `already-${noticeState}`;
    } catch (error) {
      if (error instanceof ChannelError && error.code === 'conflict') {
        return fail(409, {
          message: conflictMessage,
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

  requestDelete: async ({ request, cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }

    const form = await request.formData();
    const channelId = readString(form, 'channelId');
    try {
      const deleteConfirmation = await requestChannelDelete(
        locals.databaseUrl,
        { channelId },
        locals.databaseSsl,
      );
      return { deleteConfirmation };
    } catch (error) {
      if (error instanceof ChannelDeletionError && error.code === 'not_found') {
        return fail(400, { message: 'The channel could not be found.' });
      }
      return fail(400, { message: 'The channel could not be loaded.' });
    }
  },

  delete: async ({ request, cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }

    const form = await request.formData();
    const channelId = readString(form, 'channelId');
    let notice = 'deleted';
    try {
      const result = await deleteChannel(
        locals.databaseUrl,
        { channelId, actorUserId: session.userId },
        locals.databaseSsl,
      );
      notice = result.status === 'deleted' ? 'deleted' : 'absent';
    } catch (error) {
      if (error instanceof ChannelDeletionError) {
        if (error.code === 'retryable') {
          return fail(503, {
            message: 'A channel sync is running. Try again after it finishes.',
          });
        }
        if (error.code === 'invalid' || error.code === 'not_found') {
          return fail(400, { message: 'The channel could not be deleted.' });
        }
      }
      return fail(500, { message: 'The channel could not be deleted.' });
    }
    redirect(303, `/admin/channels?notice=${notice}`);
  },
};
