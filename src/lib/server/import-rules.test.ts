import { describe, expect, it } from 'vitest';
import {
  classifySourceText,
  parseIso8601Duration,
  suggestSourceTags,
  validateSourceCandidate,
  type SourceCandidate,
} from './import-rules';

const clearTerms = [
  'routine',
  'flow',
  'mobility',
  'stretch',
  'yoga',
  'pilates',
  'workout',
  'practice',
  'sequence',
  'breathwork',
  'exercise',
];

describe('source classification', () => {
  it.each(clearTerms)('classifies a title containing %s as clear', (term) => {
    expect(classifySourceText({ title: `Morning ${term.toUpperCase()}`, description: '' })).toBe(
      'clear',
    );
  });

  it.each(clearTerms)('classifies a description containing %s as clear', (term) => {
    expect(classifySourceText({ title: 'Evening session', description: `A gentle ${term}` })).toBe(
      'clear',
    );
  });

  it('ignores a term embedded in a longer word', () => {
    expect(
      classifySourceText({ title: 'Routines and flowcharts', description: 'Preworkout notes' }),
    ).toBe('uncertain');
  });

  it('matches a whole word surrounded by punctuation', () => {
    expect(classifySourceText({ title: 'Morning routine!', description: '' })).toBe('clear');
  });

  it('classifies text without a listed term as uncertain', () => {
    expect(classifySourceText({ title: 'Quiet evening session', description: 'Wind down' })).toBe(
      'uncertain',
    );
  });

  it('classifies empty text as uncertain', () => {
    expect(classifySourceText({ title: '', description: '' })).toBe('uncertain');
  });
});

const allowedChannelId = 'UCallowlisted001';

function sourceCandidate(overrides: Partial<SourceCandidate> = {}): SourceCandidate {
  return {
    playlistItemId: 'playlist-item-1',
    videoId: 'clearVid001',
    channelId: allowedChannelId,
    title: 'Clear Routine',
    description: 'A steady flow',
    duration: 'PT5M',
    liveBroadcastContent: 'none',
    uploadStatus: 'processed',
    privacyStatus: 'public',
    embeddable: true,
    ...overrides,
  };
}

describe('ISO-8601 duration parsing', () => {
  it.each([
    ['PT0S', 0],
    ['PT1S', 1],
    ['PT45S', 45],
    ['PT1M', 60],
    ['PT1M30S', 90],
    ['PT12M34S', 754],
    ['PT1H', 3600],
    ['PT1H2M3S', 3723],
    ['PT2H', 7200],
  ])('parses %s as %i seconds', (value, expected) => {
    expect(parseIso8601Duration(value)).toBe(expected);
  });

  it.each(['', 'PT', 'P1D', 'PT1M30', '1H2M3S', 'PT1.5S'])(
    'rejects malformed duration %j',
    (value) => {
      expect(parseIso8601Duration(value)).toBeNull();
    },
  );
});

describe('source metadata validation', () => {
  it('accepts a complete public processed video and returns normalised metadata', () => {
    expect(validateSourceCandidate(sourceCandidate(), allowedChannelId)).toEqual({
      valid: true,
      source: {
        playlistItemId: 'playlist-item-1',
        videoId: 'clearVid001',
        channelId: allowedChannelId,
        title: 'Clear Routine',
        description: 'A steady flow',
        durationSeconds: 300,
      },
    });
  });

  it('accepts a missing description and a null embeddable flag', () => {
    expect(
      validateSourceCandidate(
        sourceCandidate({ description: undefined, embeddable: null }),
        allowedChannelId,
      ),
    ).toEqual({
      valid: true,
      source: {
        playlistItemId: 'playlist-item-1',
        videoId: 'clearVid001',
        channelId: allowedChannelId,
        title: 'Clear Routine',
        description: '',
        durationSeconds: 300,
      },
    });
  });

  it.each([
    {
      name: 'a malformed video id',
      overrides: { videoId: 'bad-id' },
      sourceItemId: 'bad-id',
      reason: 'invalid_metadata',
    },
    {
      name: 'a missing video id',
      overrides: { videoId: undefined },
      sourceItemId: 'playlist-item-1',
      reason: 'missing_identity',
    },
    {
      name: 'a whitespace-only title',
      overrides: { title: '   ' },
      sourceItemId: 'clearVid001',
      reason: 'missing_title',
    },
    {
      name: 'a malformed duration',
      overrides: { duration: 'not-a-duration' },
      sourceItemId: 'clearVid001',
      reason: 'invalid_metadata',
    },
    {
      name: 'a missing duration',
      overrides: { duration: undefined },
      sourceItemId: 'clearVid001',
      reason: 'invalid_metadata',
    },
    {
      name: 'a zero duration',
      overrides: { duration: 'PT0S' },
      sourceItemId: 'clearVid001',
      reason: 'non_positive_duration',
    },
    {
      name: 'a live broadcast',
      overrides: { liveBroadcastContent: 'live' },
      sourceItemId: 'clearVid001',
      reason: 'live_or_upcoming',
    },
    {
      name: 'an upcoming broadcast',
      overrides: { liveBroadcastContent: 'upcoming' },
      sourceItemId: 'clearVid001',
      reason: 'live_or_upcoming',
    },
    {
      name: 'a private video',
      overrides: { privacyStatus: 'private' },
      sourceItemId: 'clearVid001',
      reason: 'source_not_public',
    },
    {
      name: 'an unlisted video',
      overrides: { privacyStatus: 'unlisted' },
      sourceItemId: 'clearVid001',
      reason: 'source_not_public',
    },
    {
      name: 'a deleted video',
      overrides: { uploadStatus: 'deleted' },
      sourceItemId: 'clearVid001',
      reason: 'source_deleted',
    },
    {
      name: 'a failed upload',
      overrides: { uploadStatus: 'failed' },
      sourceItemId: 'clearVid001',
      reason: 'source_deleted',
    },
    {
      name: 'a rejected upload',
      overrides: { uploadStatus: 'rejected' },
      sourceItemId: 'clearVid001',
      reason: 'source_deleted',
    },
    {
      name: 'a non-embeddable video',
      overrides: { embeddable: false },
      sourceItemId: 'clearVid001',
      reason: 'not_embeddable',
    },
    {
      name: 'a video from another channel',
      overrides: { channelId: 'UCotherchannel001' },
      sourceItemId: 'clearVid001',
      reason: 'identity_conflict',
    },
  ])('rejects $name with $reason', ({ overrides, sourceItemId, reason }) => {
    expect(validateSourceCandidate(sourceCandidate(overrides), allowedChannelId)).toEqual({
      valid: false,
      sourceItemId,
      reason,
    });
  });
});

describe('tag suggestions', () => {
  it('keeps the channel default for a kind even when a rule tag matches', () => {
    const result = suggestSourceTags({
      title: 'Rule Focus Routine',
      description: '',
      channelDefaults: [{ tagId: 'tag-default', kind: 'body_focus', tagName: 'Default Focus' }],
      availableTags: [{ id: 'tag-rule', kind: 'body_focus', name: 'Rule Focus' }],
    });

    expect(result.sort()).toEqual(['tag-default']);
  });

  it('matches an existing tag of a kind without a channel default', () => {
    const result = suggestSourceTags({
      title: 'Discipline Alpha',
      description: '',
      channelDefaults: [],
      availableTags: [{ id: 'tag-alpha', kind: 'discipline', name: 'Discipline Alpha' }],
    });

    expect(result).toEqual(['tag-alpha']);
  });

  it('matches a whole phrase in the description case-insensitively', () => {
    const result = suggestSourceTags({
      title: 'Evening session',
      description: 'A DEEP REST practice',
      channelDefaults: [],
      availableTags: [{ id: 'tag-deep-rest', kind: 'experience_level', name: 'Deep Rest' }],
    });

    expect(result).toEqual(['tag-deep-rest']);
  });

  it('does not match a tag name inside a longer word', () => {
    const result = suggestSourceTags({
      title: 'Flowchart basics',
      description: '',
      channelDefaults: [],
      availableTags: [{ id: 'tag-flow', kind: 'discipline', name: 'Flow' }],
    });

    expect(result).toEqual([]);
  });

  it('leaves a kind unspecified when more than one tag of that kind matches', () => {
    const result = suggestSourceTags({
      title: 'Alpha Beta',
      description: '',
      channelDefaults: [],
      availableTags: [
        { id: 'tag-alpha', kind: 'discipline', name: 'Alpha' },
        { id: 'tag-beta', kind: 'discipline', name: 'Beta' },
      ],
    });

    expect(result).toEqual([]);
  });

  it('leaves a kind unspecified when no tag of that kind matches', () => {
    const result = suggestSourceTags({
      title: 'Delta',
      description: '',
      channelDefaults: [],
      availableTags: [{ id: 'tag-gamma', kind: 'equipment', name: 'Gamma' }],
    });

    expect(result).toEqual([]);
  });

  it('deduplicates a default tag that also matches the source text', () => {
    const result = suggestSourceTags({
      title: 'Default Focus Routine',
      description: '',
      channelDefaults: [{ tagId: 'tag-default', kind: 'body_focus', tagName: 'Default Focus' }],
      availableTags: [{ id: 'tag-default', kind: 'body_focus', name: 'Default Focus' }],
    });

    expect(result).toEqual(['tag-default']);
  });

  it('combines channel defaults and one matching tag per remaining kind', () => {
    const result = suggestSourceTags({
      title: 'Alpha Beta Routine',
      description: '',
      channelDefaults: [{ tagId: 'tag-default', kind: 'body_focus', tagName: 'Default Focus' }],
      availableTags: [
        { id: 'tag-alpha', kind: 'discipline', name: 'Alpha' },
        { id: 'tag-beta', kind: 'equipment', name: 'Beta' },
      ],
    });

    expect(result.sort()).toEqual(['tag-alpha', 'tag-beta', 'tag-default']);
  });

  it('keeps a channel default even when its name is absent from the source text', () => {
    const result = suggestSourceTags({
      title: 'Something else',
      description: '',
      channelDefaults: [{ tagId: 'tag-default', kind: 'body_focus', tagName: 'Default Focus' }],
      availableTags: [],
    });

    expect(result).toEqual(['tag-default']);
  });
});
