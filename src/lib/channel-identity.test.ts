import { describe, expect, it } from 'vitest';
import {
  isCanonicalChannelId,
  parseChannelUrlInput,
  parseManualChannelId,
} from './channel-identity';

const CHANNEL_ID = 'UCabcdefghijklmnopqrstuv';
const SHORT_CHANNEL_ID = 'UCabcdefghijklmnopqrstu';
const LONG_CHANNEL_ID = 'UCabcdefghijklmnopqrstuvw';
const LEGACY_CHANNEL_ID = 'UC-synthetic-published-channel';
const NFKC_CHANNEL_ID = 'UC1234567890123456789012';
const NFKC_CHANNEL_INPUT = ' ＵＣ１２３４５６７８９０１２３４５６７８９０１２ ';

describe('isCanonicalChannelId', () => {
  it('accepts a 24-character channel id starting with UC', () => {
    expect(isCanonicalChannelId(CHANNEL_ID)).toBe(true);
  });

  it('accepts letters, digits, underscores and hyphens in the channel id body', () => {
    expect(isCanonicalChannelId('UCAb_9-zyxwvutsrqponmlkj')).toBe(true);
  });

  it.each([
    ['a 23-character id', SHORT_CHANNEL_ID],
    ['a 25-character id', LONG_CHANNEL_ID],
    ['a legacy non-strict id', LEGACY_CHANNEL_ID],
    ['a lowercase uc prefix', 'ucabcdefghijklmnopqrstuv'],
    ['a wrong prefix', 'ABabcdefghijklmnopqrstuv'],
    ['an invalid body character', 'UCabcdefghijklmnopqrstu.'],
    ['a whitespace-padded id', ` ${CHANNEL_ID} `],
    ['an empty value', ''],
  ])('rejects %s', (_label, value) => {
    expect(isCanonicalChannelId(value)).toBe(false);
  });
});

describe('parseChannelUrlInput accepted forms', () => {
  it.each([
    ['a bare youtube.com channel URL', `youtube.com/channel/${CHANNEL_ID}`],
    ['an https scheme', `https://youtube.com/channel/${CHANNEL_ID}`],
    ['an http scheme', `http://youtube.com/channel/${CHANNEL_ID}`],
    ['a www host without a scheme', `www.youtube.com/channel/${CHANNEL_ID}`],
    ['an m host without a scheme', `m.youtube.com/channel/${CHANNEL_ID}`],
    ['a www host with https', `https://www.youtube.com/channel/${CHANNEL_ID}`],
    ['an m host with https', `https://m.youtube.com/channel/${CHANNEL_ID}`],
    ['a trailing slash', `https://youtube.com/channel/${CHANNEL_ID}/`],
    ['a query string', `https://youtube.com/channel/${CHANNEL_ID}?si=abc`],
    ['a hash fragment', `https://youtube.com/channel/${CHANNEL_ID}#section`],
    ['a query and hash', `https://youtube.com/channel/${CHANNEL_ID}?si=abc#section`],
    ['a trailing slash and query', `https://youtube.com/channel/${CHANNEL_ID}/?si=abc`],
    ['surrounding whitespace', `  https://youtube.com/channel/${CHANNEL_ID}  `],
    ['surrounding tabs and newlines', `\t\nyoutube.com/channel/${CHANNEL_ID}\n\t`],
  ])('accepts %s', (_label, input) => {
    expect(parseChannelUrlInput(input)).toEqual({ status: 'ok', channelId: CHANNEL_ID });
  });
});

describe('parseChannelUrlInput manual entry', () => {
  it('directs a bare strict channel id to manual entry', () => {
    expect(parseChannelUrlInput(CHANNEL_ID)).toEqual({
      status: 'manual-required',
      channelId: CHANNEL_ID,
    });
  });

  it('trims a bare strict channel id before directing it to manual entry', () => {
    expect(parseChannelUrlInput(`  ${CHANNEL_ID}  `)).toEqual({
      status: 'manual-required',
      channelId: CHANNEL_ID,
    });
  });

  it('directs an NFKC-normalised bare strict channel id to manual entry', () => {
    expect(parseChannelUrlInput(NFKC_CHANNEL_INPUT)).toEqual({
      status: 'manual-required',
      channelId: NFKC_CHANNEL_ID,
    });
  });
});

describe('parseChannelUrlInput empty input', () => {
  it.each([
    ['an empty string', ''],
    ['spaces only', '   '],
    ['tabs and newlines only', '\t\n '],
  ])('rejects %s as empty', (_label, input) => {
    expect(parseChannelUrlInput(input)).toEqual({ status: 'invalid', reason: 'empty' });
  });
});

describe('parseChannelUrlInput unsupported forms', () => {
  it.each([
    ['an at-handle URL', 'https://youtube.com/@handle'],
    ['a bare at-handle', '@handle'],
    ['a bare handle', 'some-handle'],
    ['a c-path URL', `https://youtube.com/c/some-name`],
    ['a user-path URL', `https://youtube.com/user/some-name`],
    ['a bare youtube.com name path', 'https://youtube.com/some-name'],
    ['a watch URL', 'https://youtube.com/watch?v=abcdefghijk'],
    ['a playlist URL', 'https://youtube.com/playlist?list=abcdefghijk'],
    ['a shorts URL', 'https://youtube.com/shorts/abcdefghijk'],
    ['an embed URL', 'https://youtube.com/embed/abcdefghijk'],
    ['a results URL', 'https://youtube.com/results?search_query=abc'],
    ['another host', `https://vimeo.com/channel/${CHANNEL_ID}`],
    ['a youtu.be short link', `https://youtu.be/${CHANNEL_ID}`],
    ['an ftp scheme', `ftp://youtube.com/channel/${CHANNEL_ID}`],
    ['unstructured text', 'not a channel url'],
  ])('rejects %s as unsupported', (_label, input) => {
    expect(parseChannelUrlInput(input)).toEqual({ status: 'invalid', reason: 'unsupported' });
  });

  it('rejects a bare non-strict UC value as an unsupported handle', () => {
    expect(parseChannelUrlInput(LEGACY_CHANNEL_ID)).toEqual({
      status: 'invalid',
      reason: 'unsupported',
    });
  });

  it('rejects a bare wrong-length UC value as an unsupported handle', () => {
    expect(parseChannelUrlInput(SHORT_CHANNEL_ID)).toEqual({
      status: 'invalid',
      reason: 'unsupported',
    });
  });
});

describe('parseChannelUrlInput malformed channel URLs', () => {
  it.each([
    ['a 23-character id', `https://youtube.com/channel/${SHORT_CHANNEL_ID}`],
    ['a 25-character id', `https://youtube.com/channel/${LONG_CHANNEL_ID}`],
    ['a legacy non-strict id', `https://youtube.com/channel/${LEGACY_CHANNEL_ID}`],
    ['an id with an invalid character', 'https://youtube.com/channel/UCabcdefghijklmnopqrstu.'],
    ['an id with internal whitespace', 'https://youtube.com/channel/UCabcdefghijklmnopqrstu v'],
  ])('rejects %s as malformed', (_label, input) => {
    expect(parseChannelUrlInput(input)).toEqual({ status: 'invalid', reason: 'malformed' });
  });
});

describe('parseManualChannelId', () => {
  it('accepts a strict channel id', () => {
    expect(parseManualChannelId(CHANNEL_ID)).toEqual({ status: 'ok', channelId: CHANNEL_ID });
  });

  it('trims surrounding whitespace', () => {
    expect(parseManualChannelId(`  ${CHANNEL_ID}  `)).toEqual({
      status: 'ok',
      channelId: CHANNEL_ID,
    });
  });

  it('NFKC-normalises a full-width channel id', () => {
    expect(parseManualChannelId(NFKC_CHANNEL_INPUT)).toEqual({
      status: 'ok',
      channelId: NFKC_CHANNEL_ID,
    });
  });

  it.each([
    ['an empty string', ''],
    ['spaces only', '   '],
    ['tabs and newlines only', '\t\n '],
  ])('rejects %s as empty', (_label, input) => {
    expect(parseManualChannelId(input)).toEqual({ status: 'invalid', reason: 'empty' });
  });

  it.each([
    ['a 23-character id', SHORT_CHANNEL_ID],
    ['a 25-character id', LONG_CHANNEL_ID],
    ['a legacy non-strict id', LEGACY_CHANNEL_ID],
    ['a lowercase uc prefix', 'ucabcdefghijklmnopqrstuv'],
    ['an id with an invalid character', 'UCabcdefghijklmnopqrstu.'],
    ['an id with internal whitespace', 'UCabcdefghijklmnopqrstu v'],
    ['a channel URL', `https://youtube.com/channel/${CHANNEL_ID}`],
    ['an at-handle', '@handle'],
  ])('rejects %s as malformed', (_label, input) => {
    expect(parseManualChannelId(input)).toEqual({ status: 'invalid', reason: 'malformed' });
  });
});
