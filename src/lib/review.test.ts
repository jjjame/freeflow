import { describe, expect, it } from 'vitest';
import { findPublicationIssues } from './review';

const validCandidate = {
  youtubeVideoId: 'abcdefghijk',
  title: 'Valid Editorial Title',
  channelName: 'Valid Channel',
  channelYoutubeId: 'UC-valid-channel',
  durationSeconds: 600,
};

describe('publication requirement checks', () => {
  it('accepts a complete candidate', () => {
    expect(findPublicationIssues(validCandidate)).toEqual([]);
  });

  it('accepts surrounding whitespace around otherwise present text', () => {
    expect(
      findPublicationIssues({
        youtubeVideoId: '  abcdefghijk  ',
        title: '  Trimmed Editorial Title  ',
        channelName: '  Trimmed Channel  ',
        channelYoutubeId: '  UC-trimmed-channel  ',
        durationSeconds: 1,
      }),
    ).toEqual([]);
  });

  it('reports a missing source identity', () => {
    expect(
      findPublicationIssues({ ...validCandidate, youtubeVideoId: '   ' }),
    ).toEqual(['missing_source_identity']);
  });

  it('reports a missing editorial title', () => {
    expect(findPublicationIssues({ ...validCandidate, title: ' \t\n ' })).toEqual([
      'missing_title',
    ]);
  });

  it.each([
    { field: 'channel name', candidate: { ...validCandidate, channelName: ' ' } },
    {
      field: 'YouTube channel id',
      candidate: { ...validCandidate, channelYoutubeId: '\t' },
    },
  ])('reports a missing channel when the $field is empty', ({ candidate }) => {
    expect(findPublicationIssues(candidate)).toEqual(['missing_channel']);
  });

  it('reports a zero duration', () => {
    expect(findPublicationIssues({ ...validCandidate, durationSeconds: 0 })).toEqual([
      'non_positive_duration',
    ]);
  });

  it('reports a negative duration', () => {
    expect(findPublicationIssues({ ...validCandidate, durationSeconds: -1 })).toEqual([
      'non_positive_duration',
    ]);
  });

  it('reports every missing requirement in a stable order', () => {
    expect(
      findPublicationIssues({
        youtubeVideoId: '',
        title: '   ',
        channelName: '',
        channelYoutubeId: '   ',
        durationSeconds: 0,
      }),
    ).toEqual([
      'missing_source_identity',
      'missing_title',
      'missing_channel',
      'non_positive_duration',
    ]);
  });
});
