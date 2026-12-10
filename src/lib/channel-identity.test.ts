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
const NFKC_HANDLE_INPUT = ' ＠Ｅ２Ｅ－Ｈａｎｄｌｅ ';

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

describe('parseChannelUrlInput accepted channel id forms', () => {
  it.each([
    ['a bare youtube.com channel URL', `youtube.com/channel/${CHANNEL_ID}`],
    ['an https scheme', `https://youtube.com/channel/${CHANNEL_ID}`],
    ['an http scheme', `http://youtube.com/channel/${CHANNEL_ID}`],
    ['a www host without a scheme', `www.youtube.com/channel/${CHANNEL_ID}`],
    ['an m host without a scheme', `m.youtube.com/channel/${CHANNEL_ID}`],
    ['a www host with https', `https://www.youtube.com/channel/${CHANNEL_ID}`],
    ['an m host with https', `https://m.youtube.com/channel/${CHANNEL_ID}`],
    ['an uppercase scheme and host', `HTTPS://WWW.YOUTUBE.COM/channel/${CHANNEL_ID}`],
    ['a trailing slash', `https://youtube.com/channel/${CHANNEL_ID}/`],
    ['a query string', `https://youtube.com/channel/${CHANNEL_ID}?si=abc`],
    ['a hash fragment', `https://youtube.com/channel/${CHANNEL_ID}#section`],
    ['a query and hash', `https://youtube.com/channel/${CHANNEL_ID}?si=abc#section`],
    ['a trailing slash and query', `https://youtube.com/channel/${CHANNEL_ID}/?si=abc`],
    ['surrounding whitespace', `  https://youtube.com/channel/${CHANNEL_ID}  `],
    ['surrounding tabs and newlines', `\t\nyoutube.com/channel/${CHANNEL_ID}\n\t`],
  ])('accepts %s', (_label, input) => {
    expect(parseChannelUrlInput(input)).toEqual({
      status: 'ok',
      target: 'channel-id',
      channelId: CHANNEL_ID,
    });
  });

  it('normalises a full-width channel id URL before extraction', () => {
    expect(parseChannelUrlInput(`ｙｏｕｔｕｂｅ．ｃｏｍ／ｃｈａｎｎｅｌ／${CHANNEL_ID}`)).toEqual({
      status: 'ok',
      target: 'channel-id',
      channelId: CHANNEL_ID,
    });
  });
});

describe('parseChannelUrlInput handle forms', () => {
  it.each([
    ['a bare at-handle', '@Handle'],
    ['a bare handle', 'Handle'],
    ['a lowercase bare handle', 'handle'],
    ['an at-handle URL', 'https://youtube.com/@Handle'],
    ['a www at-handle URL', 'https://www.youtube.com/@Handle'],
    ['an m at-handle URL', 'https://m.youtube.com/@Handle'],
    ['an schemeless at-handle URL', 'youtube.com/@Handle'],
    ['a trailing slash', 'https://youtube.com/@Handle/'],
    ['a query string', 'https://youtube.com/@Handle?si=abc'],
    ['a hash fragment', 'https://youtube.com/@Handle#section'],
    ['a query and hash', 'https://youtube.com/@Handle?si=abc#section'],
    ['surrounding whitespace', '  @Handle  '],
  ])('accepts %s as the same lowercased handle', (_label, input) => {
    expect(parseChannelUrlInput(input)).toEqual({
      status: 'ok',
      target: 'handle',
      handle: 'handle',
    });
  });

  it.each([
    ['a bare at-handle', '@handle'],
    ['a bare handle', 'handle'],
    ['an at-handle URL', 'https://youtube.com/@handle'],
  ])('returns the same canonical result for %s', (_label, input) => {
    expect(parseChannelUrlInput(input)).toEqual({
      status: 'ok',
      target: 'handle',
      handle: 'handle',
    });
  });

  it.each([
    ['a bare legacy id', LEGACY_CHANNEL_ID],
    ['a bare short UC value', SHORT_CHANNEL_ID],
    ['a bare long UC value', LONG_CHANNEL_ID],
    ['a bare UC value with an invalid body character', 'UCabcdefghijklmnopqrstu.'],
  ])('treats %s as a lowercased handle', (_label, input) => {
    expect(parseChannelUrlInput(input)).toEqual({
      status: 'ok',
      target: 'handle',
      handle: input.toLowerCase(),
    });
  });

  it('NFKC-normalises and lowercases a full-width at-handle', () => {
    expect(parseChannelUrlInput(NFKC_HANDLE_INPUT)).toEqual({
      status: 'ok',
      target: 'handle',
      handle: 'e2e-handle',
    });
  });
});

describe('parseChannelUrlInput username and custom forms', () => {
  it.each([
    ['a user URL', 'https://youtube.com/user/some-name'],
    ['a schemeless user URL', 'youtube.com/user/some-name'],
    ['a www user URL', 'https://www.youtube.com/user/some-name'],
    ['a trailing slash', 'https://youtube.com/user/some-name/'],
    ['a query string', 'https://youtube.com/user/some-name?si=abc'],
    ['a hash fragment', 'https://youtube.com/user/some-name#section'],
  ])('extracts %s as a username', (_label, input) => {
    expect(parseChannelUrlInput(input)).toEqual({
      status: 'ok',
      target: 'username',
      username: 'some-name',
    });
  });

  it.each([
    ['a c-path URL', 'https://youtube.com/c/some-name'],
    ['a schemeless c-path URL', 'youtube.com/c/some-name'],
    ['an m c-path URL', 'https://m.youtube.com/c/some-name'],
    ['a trailing slash', 'https://youtube.com/c/some-name/'],
    ['a query string', 'https://youtube.com/c/some-name?si=abc'],
    ['a bare youtube.com name path', 'https://youtube.com/some-name'],
    ['a schemeless bare name path', 'youtube.com/some-name'],
    ['a www bare name path', 'https://www.youtube.com/some-name'],
  ])('extracts %s as a custom name', (_label, input) => {
    expect(parseChannelUrlInput(input)).toEqual({
      status: 'ok',
      target: 'custom',
      name: 'some-name',
    });
  });

  it('keeps a hyphenated user path valid', () => {
    expect(parseChannelUrlInput('https://youtube.com/user/some-handle')).toEqual({
      status: 'ok',
      target: 'username',
      username: 'some-handle',
    });
  });

  it('keeps a hyphenated c path valid', () => {
    expect(parseChannelUrlInput('https://youtube.com/c/some-handle')).toEqual({
      status: 'ok',
      target: 'custom',
      name: 'some-handle',
    });
  });

  it('keeps a hyphenated bare name path valid', () => {
    expect(parseChannelUrlInput('https://youtube.com/some-handle')).toEqual({
      status: 'ok',
      target: 'custom',
      name: 'some-handle',
    });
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
    ['a watch URL', 'https://youtube.com/watch?v=abcdefghijk'],
    ['a playlist URL', 'https://youtube.com/playlist?list=abcdefghijk'],
    ['a shorts URL', 'https://youtube.com/shorts/abcdefghijk'],
    ['an embed URL', 'https://youtube.com/embed/abcdefghijk'],
    ['a results URL', 'https://youtube.com/results?search_query=abc'],
    ['a feed URL', 'https://youtube.com/feed/trending'],
    ['another host', `https://vimeo.com/channel/${CHANNEL_ID}`],
    ['a youtu.be short link', `https://youtu.be/${CHANNEL_ID}`],
    ['an ftp scheme', `ftp://youtube.com/channel/${CHANNEL_ID}`],
    ['unstructured text', 'not a channel url'],
  ])('rejects %s as unsupported', (_label, input) => {
    expect(parseChannelUrlInput(input)).toEqual({ status: 'invalid', reason: 'unsupported' });
  });
});

describe('parseChannelUrlInput malformed channel URLs', () => {
  it.each([
    ['a 23-character id', `https://youtube.com/channel/${SHORT_CHANNEL_ID}`],
    ['a 25-character id', `https://youtube.com/channel/${LONG_CHANNEL_ID}`],
    ['a legacy non-strict id', `https://youtube.com/channel/${LEGACY_CHANNEL_ID}`],
    ['an id with an invalid character', 'https://youtube.com/channel/UCabcdefghijklmnopqrstu.'],
    ['an id with internal whitespace', 'https://youtube.com/channel/UCabcdefghijklmnopqrstu v'],
    ['an empty channel id', 'https://youtube.com/channel/'],
  ])('rejects %s as malformed', (_label, input) => {
    expect(parseChannelUrlInput(input)).toEqual({ status: 'invalid', reason: 'malformed' });
  });

  it.each([
    ['a bare at-handle path', 'https://youtube.com/@'],
    ['an at-handle path with only a trailing slash', 'https://youtube.com/@/'],
    ['a percent-encoded custom path', 'https://youtube.com/c/Yoga%20With%20Adriene'],
    ['a percent-encoded username path', 'https://youtube.com/user/Invalid%20Name'],
    ['a percent-encoded bare name path', 'https://youtube.com/Not%20A%20Handle'],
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
