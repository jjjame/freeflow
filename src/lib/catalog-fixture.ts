import type { TagKind } from './taxonomy';

export type CatalogFixtureStatus = 'draft' | 'published' | 'unpublished';
export type CatalogFixtureSourceStatus = 'available' | 'unavailable';
export type CatalogFixtureClassification = 'clear' | 'uncertain';

export interface CatalogFixtureChannel {
  id: string;
  youtubeChannelId: string;
  displayName: string;
  enabled?: boolean;
}

export interface CatalogFixtureTag {
  id: string;
  kind: TagKind;
  name: string;
  slug: string;
  parentId: string | null;
}

export interface CatalogFixtureTagAlias {
  tagId: string;
  alias: string;
}

export interface CatalogFixtureRoutineTag {
  routineId: string;
  tagId: string;
}

export interface CatalogFixtureRoutine {
  id: string;
  youtubeVideoId: string;
  channelId: string;
  title: string;
  channel: string;
  durationSeconds: number;
  status: CatalogFixtureStatus;
  sourceStatus: CatalogFixtureSourceStatus;
  sourceTitle?: string;
  sourceDescription?: string;
  classification?: CatalogFixtureClassification;
  version?: number;
  generalDaily?: boolean;
}

export const CHANNEL_ID = '11111111-1111-4111-8111-111111111111';
export const DRAFT_CHANNEL_ID = '22222222-2222-4222-8222-222222222222';
export const SECOND_CHANNEL_ID = '77777777-7777-4777-8777-777777777777';
export const UNAVAILABLE_CHANNEL_ID = '88888888-8888-4888-8888-888888888888';
export const DISABLED_CHANNEL_ID = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';
export const BOUNDARY_CHANNEL_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

export const CHANNEL_YOUTUBE_ID = 'UC-synthetic-published-channel';
export const SECOND_CHANNEL_YOUTUBE_ID = 'UC-synthetic-mobility-channel';
export const DRAFT_CHANNEL_YOUTUBE_ID = 'UC-synthetic-draft-channel';
export const UNAVAILABLE_CHANNEL_YOUTUBE_ID = 'UC-synthetic-archive-channel';
export const DISABLED_CHANNEL_YOUTUBE_ID = 'UC-synthetic-disabled-channel';
export const BOUNDARY_CHANNEL_YOUTUBE_ID = 'UC-synthetic-boundary-channel';

export const BOUNDARY_ROUTINE_CHANNEL = 'Boundary Range Studio';
export const DISABLED_ROUTINE_CHANNEL = 'Free Flow Disabled Source';

export const PUBLISHED_YOUTUBE_ID = 'synthetic-published-video';
export const DRAFT_YOUTUBE_ID = 'synthetic-draft-video';
export const UNAVAILABLE_YOUTUBE_ID = 'synthetic-unavailable-video';
export const DISABLED_YOUTUBE_ID = 'synthetic-disabled-video';

export const PUBLISHED_ROUTINE_ID = '33333333-3333-4333-8333-333333333333';
export const GENERAL_POOL_ROUTINE_IDS = [
  PUBLISHED_ROUTINE_ID,
  '10000000-0000-4000-8000-000000000003',
];
export const DRAFT_ROUTINE_ID = '44444444-4444-4444-8444-444444444444';
export const UNPUBLISHED_ROUTINE_ID = '55555555-5555-4555-8555-555555555555';
export const UNAVAILABLE_ROUTINE_ID = '66666666-6666-4666-8666-666666666666';
export const DISABLED_ROUTINE_ID = 'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2';

export const PUBLISHED_ROUTINE_TITLE = 'Morning Mobility Reset';
export const PUBLISHED_ROUTINE_CHANNEL = 'Free Flow Studio';
export const SECOND_ROUTINE_CHANNEL = 'MOBILITY LAB';
export const DRAFT_ROUTINE_CHANNEL = 'Draft Source Channel';
export const UNAVAILABLE_ROUTINE_CHANNEL = 'Free Flow Archive';

export const PUBLISHED_ROUTINE_DURATION_SECONDS = 754;
export const PUBLISHED_ROUTINE_DURATION_LABEL = '12:34';
export const DRAFT_ROUTINE_TITLE = 'Unreviewed Draft Session';
export const DRAFT_ROUTINE_DURATION_SECONDS = 600;
export const DRAFT_ROUTINE_DURATION_LABEL = '10:00';
export const UNPUBLISHED_ROUTINE_TITLE = 'Unpublished Evening Flow';
export const UNPUBLISHED_ROUTINE_DURATION_SECONDS = 620;
export const UNAVAILABLE_ROUTINE_TITLE = 'Archived Morning Mobility';
export const UNAVAILABLE_ROUTINE_DURATION_SECONDS = 611;
export const UNAVAILABLE_ROUTINE_DURATION_LABEL = '10:11';
export const DISABLED_ROUTINE_TITLE = 'Disabled Channel Evening Flow';
export const DISABLED_ROUTINE_DURATION_SECONDS = 630;
export const DISABLED_ROUTINE_DURATION_LABEL = '10:30';

export const REVIEW_SEED_CHANNEL_ID = '99999999-9999-4999-8999-999999999999';
export const REVIEW_DRAFT_ROUTINE_ID = 'd0000000-0000-4000-8000-000000000001';
export const REVIEW_REPEAT_DRAFT_ROUTINE_ID = 'd0000000-0000-4000-8000-000000000002';
export const REVIEW_CONCURRENCY_DRAFT_ROUTINE_ID = 'd0000000-0000-4000-8000-000000000003';
export const REVIEW_WHITESPACE_TITLE_ROUTINE_ID = 'd0000000-0000-4000-8000-000000000004';
export const REVIEW_MISSING_IDENTITY_ROUTINE_ID = 'd0000000-0000-4000-8000-000000000005';
export const REVIEW_NON_POSITIVE_DURATION_ROUTINE_ID = 'd0000000-0000-4000-8000-000000000006';
export const REVIEW_UNLINKED_CHANNEL_ROUTINE_ID = 'd0000000-0000-4000-8000-000000000007';

export const REVIEW_MOBILITY_TAG_ID = 'c0000000-0000-4000-8000-000000000001';
export const REVIEW_BEGINNER_TAG_ID = 'c0000000-0000-4000-8000-000000000002';
export const REVIEW_MAT_TAG_ID = 'c0000000-0000-4000-8000-000000000003';

export const REVIEW_DRAFT_ROUTINE_TITLE = 'Admin Review Draft';
export const REVIEW_REPEAT_DRAFT_ROUTINE_TITLE = 'Repeat Publish Draft';
export const REVIEW_CONCURRENCY_DRAFT_ROUTINE_TITLE = 'Concurrent Review Draft';
export const REVIEW_WHITESPACE_TITLE_ROUTINE_TITLE = '   ';
export const REVIEW_MISSING_IDENTITY_ROUTINE_TITLE = 'Missing Source Identity Draft';
export const REVIEW_NON_POSITIVE_DURATION_ROUTINE_TITLE = 'Non Positive Duration Draft';
export const REVIEW_UNLINKED_CHANNEL_ROUTINE_TITLE = 'Unlinked Channel Draft';

export const REVIEW_DRAFT_DURATION_SECONDS = 720;
export const REVIEW_REPEAT_DRAFT_DURATION_SECONDS = 640;
export const REVIEW_CONCURRENCY_DRAFT_DURATION_SECONDS = 680;
export const REVIEW_WHITESPACE_TITLE_DURATION_SECONDS = 700;
export const REVIEW_MISSING_IDENTITY_DURATION_SECONDS = 700;
export const REVIEW_NON_POSITIVE_DURATION_SECONDS = 0;
export const REVIEW_UNLINKED_CHANNEL_DURATION_SECONDS = 700;

export const CHANNELS: CatalogFixtureChannel[] = [
  {
    id: CHANNEL_ID,
    youtubeChannelId: CHANNEL_YOUTUBE_ID,
    displayName: PUBLISHED_ROUTINE_CHANNEL,
  },
  {
    id: SECOND_CHANNEL_ID,
    youtubeChannelId: SECOND_CHANNEL_YOUTUBE_ID,
    displayName: SECOND_ROUTINE_CHANNEL,
  },
  {
    id: BOUNDARY_CHANNEL_ID,
    youtubeChannelId: BOUNDARY_CHANNEL_YOUTUBE_ID,
    displayName: BOUNDARY_ROUTINE_CHANNEL,
  },
  {
    id: DRAFT_CHANNEL_ID,
    youtubeChannelId: DRAFT_CHANNEL_YOUTUBE_ID,
    displayName: DRAFT_ROUTINE_CHANNEL,
  },
  {
    id: UNAVAILABLE_CHANNEL_ID,
    youtubeChannelId: UNAVAILABLE_CHANNEL_YOUTUBE_ID,
    displayName: UNAVAILABLE_ROUTINE_CHANNEL,
  },
  {
    id: DISABLED_CHANNEL_ID,
    youtubeChannelId: DISABLED_CHANNEL_YOUTUBE_ID,
    displayName: DISABLED_ROUTINE_CHANNEL,
    enabled: false,
  },
];

export const PUBLISHED_ROUTINE: CatalogFixtureRoutine = {
  id: PUBLISHED_ROUTINE_ID,
  youtubeVideoId: PUBLISHED_YOUTUBE_ID,
  channelId: CHANNEL_ID,
  title: PUBLISHED_ROUTINE_TITLE,
  channel: PUBLISHED_ROUTINE_CHANNEL,
  durationSeconds: PUBLISHED_ROUTINE_DURATION_SECONDS,
  status: 'published',
  sourceStatus: 'available',
  sourceTitle: 'Updated Mobility Routine',
  sourceDescription: 'Refreshed source',
  classification: 'clear',
  version: 1,
  generalDaily: true,
};

export const DURATION_BOUNDARY_ROUTINES: CatalogFixtureRoutine[] = [
  {
    id: 'b1000000-0000-4000-8000-000000000599',
    youtubeVideoId: 'synthetic-boundary-video-0599',
    channelId: BOUNDARY_CHANNEL_ID,
    title: 'Zzz Duration Boundary 0599 Seconds',
    channel: BOUNDARY_ROUTINE_CHANNEL,
    durationSeconds: 599,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: 'b1000000-0000-4000-8000-000000000600',
    youtubeVideoId: 'synthetic-boundary-video-0600',
    channelId: BOUNDARY_CHANNEL_ID,
    title: 'Zzz Duration Boundary 0600 Seconds',
    channel: BOUNDARY_ROUTINE_CHANNEL,
    durationSeconds: 600,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: 'b1000000-0000-4000-8000-000000001199',
    youtubeVideoId: 'synthetic-boundary-video-1199',
    channelId: BOUNDARY_CHANNEL_ID,
    title: 'Zzz Duration Boundary 1199 Seconds',
    channel: BOUNDARY_ROUTINE_CHANNEL,
    durationSeconds: 1199,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: 'b1000000-0000-4000-8000-000000001200',
    youtubeVideoId: 'synthetic-boundary-video-1200',
    channelId: BOUNDARY_CHANNEL_ID,
    title: 'Zzz Duration Boundary 1200 Seconds',
    channel: BOUNDARY_ROUTINE_CHANNEL,
    durationSeconds: 1200,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: 'b1000000-0000-4000-8000-000000001799',
    youtubeVideoId: 'synthetic-boundary-video-1799',
    channelId: BOUNDARY_CHANNEL_ID,
    title: 'Zzz Duration Boundary 1799 Seconds',
    channel: BOUNDARY_ROUTINE_CHANNEL,
    durationSeconds: 1799,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: 'b1000000-0000-4000-8000-000000001800',
    youtubeVideoId: 'synthetic-boundary-video-1800',
    channelId: BOUNDARY_CHANNEL_ID,
    title: 'Zzz Duration Boundary 1800 Seconds',
    channel: BOUNDARY_ROUTINE_CHANNEL,
    durationSeconds: 1800,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: 'b1000000-0000-4000-8000-000000002699',
    youtubeVideoId: 'synthetic-boundary-video-2699',
    channelId: BOUNDARY_CHANNEL_ID,
    title: 'Zzz Duration Boundary 2699 Seconds',
    channel: BOUNDARY_ROUTINE_CHANNEL,
    durationSeconds: 2699,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: 'b1000000-0000-4000-8000-000000002700',
    youtubeVideoId: 'synthetic-boundary-video-2700',
    channelId: BOUNDARY_CHANNEL_ID,
    title: 'Zzz Duration Boundary 2700 Seconds',
    channel: BOUNDARY_ROUTINE_CHANNEL,
    durationSeconds: 2700,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: 'b1000000-0000-4000-8000-000000003599',
    youtubeVideoId: 'synthetic-boundary-video-3599',
    channelId: BOUNDARY_CHANNEL_ID,
    title: 'Zzz Duration Boundary 3599 Seconds',
    channel: BOUNDARY_ROUTINE_CHANNEL,
    durationSeconds: 3599,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: 'b1000000-0000-4000-8000-000000003600',
    youtubeVideoId: 'synthetic-boundary-video-3600',
    channelId: BOUNDARY_CHANNEL_ID,
    title: 'Zzz Duration Boundary 3600 Seconds',
    channel: BOUNDARY_ROUTINE_CHANNEL,
    durationSeconds: 3600,
    status: 'published',
    sourceStatus: 'available',
  },
];

export const PUBLISHED_ROUTINES: CatalogFixtureRoutine[] = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    youtubeVideoId: 'synthetic-published-video-01',
    channelId: CHANNEL_ID,
    title: 'Aerial Stretch 100%',
    channel: PUBLISHED_ROUTINE_CHANNEL,
    durationSeconds: 601,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    youtubeVideoId: 'synthetic-published-video-02',
    channelId: CHANNEL_ID,
    title: 'Balance Flow_',
    channel: PUBLISHED_ROUTINE_CHANNEL,
    durationSeconds: 602,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000003',
    youtubeVideoId: 'synthetic-published-video-03',
    channelId: CHANNEL_ID,
    title: 'Bedtime Wind-Down',
    channel: PUBLISHED_ROUTINE_CHANNEL,
    durationSeconds: 603,
    status: 'published',
    sourceStatus: 'available',
    generalDaily: true,
  },
  {
    id: '10000000-0000-4000-8000-000000000004',
    youtubeVideoId: 'synthetic-published-video-04',
    channelId: CHANNEL_ID,
    title: 'Chair Mobility\\',
    channel: PUBLISHED_ROUTINE_CHANNEL,
    durationSeconds: 604,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000005',
    youtubeVideoId: 'synthetic-published-video-05',
    channelId: CHANNEL_ID,
    title: 'Deep Hip Release',
    channel: PUBLISHED_ROUTINE_CHANNEL,
    durationSeconds: 605,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000006',
    youtubeVideoId: 'synthetic-published-video-06',
    channelId: CHANNEL_ID,
    title: 'Desk Reset',
    channel: PUBLISHED_ROUTINE_CHANNEL,
    durationSeconds: 606,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000007',
    youtubeVideoId: 'synthetic-published-video-07',
    channelId: CHANNEL_ID,
    title: 'Evening Unwind',
    channel: PUBLISHED_ROUTINE_CHANNEL,
    durationSeconds: 607,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000008',
    youtubeVideoId: 'synthetic-published-video-08',
    channelId: CHANNEL_ID,
    title: 'Flexible Hips',
    channel: PUBLISHED_ROUTINE_CHANNEL,
    durationSeconds: 608,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000009',
    youtubeVideoId: 'synthetic-published-video-09',
    channelId: CHANNEL_ID,
    title: 'Gentle Morning Flow',
    channel: PUBLISHED_ROUTINE_CHANNEL,
    durationSeconds: 609,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000010',
    youtubeVideoId: 'synthetic-published-video-10',
    channelId: CHANNEL_ID,
    title: 'Hip Opener Sequence',
    channel: PUBLISHED_ROUTINE_CHANNEL,
    durationSeconds: 610,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000011',
    youtubeVideoId: 'synthetic-published-video-11',
    channelId: CHANNEL_ID,
    title: 'Hips and Hamstrings',
    channel: PUBLISHED_ROUTINE_CHANNEL,
    durationSeconds: 611,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000012',
    youtubeVideoId: 'synthetic-published-video-12',
    channelId: CHANNEL_ID,
    title: 'Lower Back Relief',
    channel: PUBLISHED_ROUTINE_CHANNEL,
    durationSeconds: 612,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000013',
    youtubeVideoId: 'synthetic-published-video-13',
    channelId: CHANNEL_ID,
    title: 'Lunch Break Stretch',
    channel: PUBLISHED_ROUTINE_CHANNEL,
    durationSeconds: 613,
    status: 'published',
    sourceStatus: 'available',
  },
  PUBLISHED_ROUTINE,
  {
    id: '10000000-0000-4000-8000-000000000015',
    youtubeVideoId: 'synthetic-published-video-15',
    channelId: SECOND_CHANNEL_ID,
    title: 'Neck and Shoulders',
    channel: SECOND_ROUTINE_CHANNEL,
    durationSeconds: 615,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000016',
    youtubeVideoId: 'synthetic-published-video-16',
    channelId: SECOND_CHANNEL_ID,
    title: 'Post-Run Recovery',
    channel: SECOND_ROUTINE_CHANNEL,
    durationSeconds: 616,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000017',
    youtubeVideoId: 'synthetic-published-video-17',
    channelId: SECOND_CHANNEL_ID,
    title: 'Quick Full Body',
    channel: SECOND_ROUTINE_CHANNEL,
    durationSeconds: 617,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000018',
    youtubeVideoId: 'synthetic-published-video-18',
    channelId: SECOND_CHANNEL_ID,
    title: "Runner's Reset",
    channel: SECOND_ROUTINE_CHANNEL,
    durationSeconds: 618,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000019',
    youtubeVideoId: 'synthetic-published-video-19',
    channelId: SECOND_CHANNEL_ID,
    title: 'Seated Spinal Wave',
    channel: SECOND_ROUTINE_CHANNEL,
    durationSeconds: 619,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000020',
    youtubeVideoId: 'synthetic-published-video-20',
    channelId: SECOND_CHANNEL_ID,
    title: 'Shoulder Release',
    channel: SECOND_ROUTINE_CHANNEL,
    durationSeconds: 620,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000021',
    youtubeVideoId: 'synthetic-published-video-21',
    channelId: SECOND_CHANNEL_ID,
    title: 'Spine Care',
    channel: SECOND_ROUTINE_CHANNEL,
    durationSeconds: 621,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000022',
    youtubeVideoId: 'synthetic-published-video-22',
    channelId: SECOND_CHANNEL_ID,
    title: 'Standing Balance',
    channel: SECOND_ROUTINE_CHANNEL,
    durationSeconds: 622,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    youtubeVideoId: 'synthetic-published-video-24',
    channelId: SECOND_CHANNEL_ID,
    title: 'Sunrise Flow',
    channel: SECOND_ROUTINE_CHANNEL,
    durationSeconds: 624,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    youtubeVideoId: 'synthetic-published-video-23',
    channelId: SECOND_CHANNEL_ID,
    title: 'sunrise flow',
    channel: SECOND_ROUTINE_CHANNEL,
    durationSeconds: 623,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000025',
    youtubeVideoId: 'synthetic-published-video-25',
    channelId: SECOND_CHANNEL_ID,
    title: 'Upper Body Unwind',
    channel: SECOND_ROUTINE_CHANNEL,
    durationSeconds: 625,
    status: 'published',
    sourceStatus: 'available',
  },
  {
    id: '10000000-0000-4000-8000-000000000026',
    youtubeVideoId: 'synthetic-published-video-26',
    channelId: SECOND_CHANNEL_ID,
    title: 'Wind-Down Stretch',
    channel: SECOND_ROUTINE_CHANNEL,
    durationSeconds: 626,
    status: 'published',
    sourceStatus: 'available',
  },
  ...DURATION_BOUNDARY_ROUTINES,
];

export const PUBLIC_ROUTINE_ORDER = [
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000004',
  '10000000-0000-4000-8000-000000000005',
  '10000000-0000-4000-8000-000000000006',
  '10000000-0000-4000-8000-000000000007',
  '10000000-0000-4000-8000-000000000008',
  '10000000-0000-4000-8000-000000000009',
  '10000000-0000-4000-8000-000000000010',
  '10000000-0000-4000-8000-000000000011',
  '10000000-0000-4000-8000-000000000012',
  '10000000-0000-4000-8000-000000000013',
  PUBLISHED_ROUTINE_ID,
  '10000000-0000-4000-8000-000000000015',
  '10000000-0000-4000-8000-000000000016',
  '10000000-0000-4000-8000-000000000017',
  '10000000-0000-4000-8000-000000000018',
  '10000000-0000-4000-8000-000000000019',
  '10000000-0000-4000-8000-000000000020',
  '10000000-0000-4000-8000-000000000021',
  '10000000-0000-4000-8000-000000000022',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  '10000000-0000-4000-8000-000000000025',
  '10000000-0000-4000-8000-000000000026',
  'b1000000-0000-4000-8000-000000000599',
  'b1000000-0000-4000-8000-000000000600',
  'b1000000-0000-4000-8000-000000001199',
  'b1000000-0000-4000-8000-000000001200',
  'b1000000-0000-4000-8000-000000001799',
  'b1000000-0000-4000-8000-000000001800',
  'b1000000-0000-4000-8000-000000002699',
  'b1000000-0000-4000-8000-000000002700',
  'b1000000-0000-4000-8000-000000003599',
  'b1000000-0000-4000-8000-000000003600',
];

export const DRAFT_ROUTINE: CatalogFixtureRoutine = {
  id: DRAFT_ROUTINE_ID,
  youtubeVideoId: DRAFT_YOUTUBE_ID,
  channelId: DRAFT_CHANNEL_ID,
  title: DRAFT_ROUTINE_TITLE,
  channel: DRAFT_ROUTINE_CHANNEL,
  durationSeconds: DRAFT_ROUTINE_DURATION_SECONDS,
  status: 'draft',
  sourceStatus: 'available',
};

export const UNPUBLISHED_ROUTINE: CatalogFixtureRoutine = {
  id: UNPUBLISHED_ROUTINE_ID,
  youtubeVideoId: 'synthetic-unpublished-video',
  channelId: DRAFT_CHANNEL_ID,
  title: UNPUBLISHED_ROUTINE_TITLE,
  channel: DRAFT_ROUTINE_CHANNEL,
  durationSeconds: UNPUBLISHED_ROUTINE_DURATION_SECONDS,
  status: 'unpublished',
  sourceStatus: 'available',
};

export const UNAVAILABLE_ROUTINE: CatalogFixtureRoutine = {
  id: UNAVAILABLE_ROUTINE_ID,
  youtubeVideoId: UNAVAILABLE_YOUTUBE_ID,
  channelId: UNAVAILABLE_CHANNEL_ID,
  title: UNAVAILABLE_ROUTINE_TITLE,
  channel: UNAVAILABLE_ROUTINE_CHANNEL,
  durationSeconds: UNAVAILABLE_ROUTINE_DURATION_SECONDS,
  status: 'published',
  sourceStatus: 'unavailable',
};

export const DISABLED_ROUTINE: CatalogFixtureRoutine = {
  id: DISABLED_ROUTINE_ID,
  youtubeVideoId: DISABLED_YOUTUBE_ID,
  channelId: DISABLED_CHANNEL_ID,
  title: DISABLED_ROUTINE_TITLE,
  channel: DISABLED_ROUTINE_CHANNEL,
  durationSeconds: DISABLED_ROUTINE_DURATION_SECONDS,
  status: 'unpublished',
  sourceStatus: 'available',
};

export const NON_PUBLIC_ROUTINES: CatalogFixtureRoutine[] = [
  DRAFT_ROUTINE,
  UNPUBLISHED_ROUTINE,
  UNAVAILABLE_ROUTINE,
  DISABLED_ROUTINE,
];

export const FULL_BODY_TAG: CatalogFixtureTag = {
  id: 'a0000000-0000-4000-8000-000000000001',
  kind: 'body_focus',
  name: 'Full Body',
  slug: 'full-body',
  parentId: null,
};

export const LOWER_BODY_TAG: CatalogFixtureTag = {
  id: 'a0000000-0000-4000-8000-000000000002',
  kind: 'body_focus',
  name: 'Lower Body',
  slug: 'lower-body',
  parentId: null,
};

export const UPPER_BODY_TAG: CatalogFixtureTag = {
  id: 'a0000000-0000-4000-8000-000000000003',
  kind: 'body_focus',
  name: 'Upper Body',
  slug: 'upper-body',
  parentId: null,
};

export const HIPS_TAG: CatalogFixtureTag = {
  id: 'a0000000-0000-4000-8000-000000000004',
  kind: 'body_focus',
  name: 'Hips',
  slug: 'hips',
  parentId: LOWER_BODY_TAG.id,
};

export const HAMSTRINGS_TAG: CatalogFixtureTag = {
  id: 'a0000000-0000-4000-8000-000000000005',
  kind: 'body_focus',
  name: 'Hamstrings',
  slug: 'hamstrings',
  parentId: LOWER_BODY_TAG.id,
};

export const SHOULDERS_TAG: CatalogFixtureTag = {
  id: 'a0000000-0000-4000-8000-000000000006',
  kind: 'body_focus',
  name: 'Shoulders',
  slug: 'shoulders',
  parentId: UPPER_BODY_TAG.id,
};

export const NECK_TAG: CatalogFixtureTag = {
  id: 'a0000000-0000-4000-8000-000000000007',
  kind: 'body_focus',
  name: 'Neck',
  slug: 'neck',
  parentId: SHOULDERS_TAG.id,
};

export const CORE_TAG: CatalogFixtureTag = {
  id: 'a0000000-0000-4000-8000-000000000008',
  kind: 'body_focus',
  name: 'Core',
  slug: 'core',
  parentId: null,
};

export const BACK_TAG: CatalogFixtureTag = {
  id: 'a0000000-0000-4000-8000-000000000009',
  kind: 'body_focus',
  name: 'Back',
  slug: 'back',
  parentId: null,
};

export const HIP_FLEXORS_TAG: CatalogFixtureTag = {
  id: 'a0000000-0000-4000-8000-00000000000a',
  kind: 'body_focus',
  name: 'Hip Flexors',
  slug: 'hip-flexors',
  parentId: HIPS_TAG.id,
};

export const BODY_FOCUS_TAGS: CatalogFixtureTag[] = [
  FULL_BODY_TAG,
  LOWER_BODY_TAG,
  UPPER_BODY_TAG,
  HIPS_TAG,
  HAMSTRINGS_TAG,
  SHOULDERS_TAG,
  NECK_TAG,
  CORE_TAG,
  BACK_TAG,
  HIP_FLEXORS_TAG,
];

export const ROUTINE_BODY_FOCUS_TAGS: CatalogFixtureRoutineTag[] = [
  { routineId: '10000000-0000-4000-8000-000000000001', tagId: SHOULDERS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000002', tagId: HIPS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000003', tagId: LOWER_BODY_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000004', tagId: SHOULDERS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000005', tagId: HIPS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000007', tagId: HIPS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000008', tagId: HIPS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000009', tagId: HIPS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000010', tagId: HIPS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000011', tagId: HIPS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000011', tagId: HAMSTRINGS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000012', tagId: LOWER_BODY_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000013', tagId: SHOULDERS_TAG.id },
  { routineId: PUBLISHED_ROUTINE_ID, tagId: UPPER_BODY_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000015', tagId: SHOULDERS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000015', tagId: NECK_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000016', tagId: HAMSTRINGS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000017', tagId: FULL_BODY_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000018', tagId: HAMSTRINGS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000019', tagId: UPPER_BODY_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000020', tagId: SHOULDERS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000021', tagId: UPPER_BODY_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000022', tagId: LOWER_BODY_TAG.id },
  { routineId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', tagId: HAMSTRINGS_TAG.id },
  { routineId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', tagId: HAMSTRINGS_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000025', tagId: UPPER_BODY_TAG.id },
  { routineId: '10000000-0000-4000-8000-000000000026', tagId: HAMSTRINGS_TAG.id },
  { routineId: DRAFT_ROUTINE_ID, tagId: HIPS_TAG.id },
  { routineId: UNPUBLISHED_ROUTINE_ID, tagId: HIPS_TAG.id },
  { routineId: UNAVAILABLE_ROUTINE_ID, tagId: HIPS_TAG.id },
];

export const REVIEW_SEED_CHANNEL: CatalogFixtureChannel = {
  id: REVIEW_SEED_CHANNEL_ID,
  youtubeChannelId: '',
  displayName: 'Unlinked Source',
};

export const REVIEW_SEED_CHANNELS: CatalogFixtureChannel[] = [REVIEW_SEED_CHANNEL];

export const REVIEW_MOBILITY_TAG: CatalogFixtureTag = {
  id: REVIEW_MOBILITY_TAG_ID,
  kind: 'discipline',
  name: 'Mobility',
  slug: 'mobility',
  parentId: null,
};

export const REVIEW_BEGINNER_TAG: CatalogFixtureTag = {
  id: REVIEW_BEGINNER_TAG_ID,
  kind: 'experience_level',
  name: 'Beginner',
  slug: 'beginner',
  parentId: null,
};

export const REVIEW_MAT_TAG: CatalogFixtureTag = {
  id: REVIEW_MAT_TAG_ID,
  kind: 'equipment',
  name: 'Mat',
  slug: 'mat',
  parentId: null,
};

export const REVIEW_SEED_TAGS: CatalogFixtureTag[] = [
  REVIEW_MOBILITY_TAG,
  REVIEW_BEGINNER_TAG,
  REVIEW_MAT_TAG,
];

export const REVIEW_DRAFT_ROUTINE: CatalogFixtureRoutine = {
  id: REVIEW_DRAFT_ROUTINE_ID,
  youtubeVideoId: 'reviewDraft',
  channelId: CHANNEL_ID,
  title: REVIEW_DRAFT_ROUTINE_TITLE,
  channel: PUBLISHED_ROUTINE_CHANNEL,
  durationSeconds: REVIEW_DRAFT_DURATION_SECONDS,
  status: 'draft',
  sourceStatus: 'available',
  sourceTitle: 'Admin Review Source',
  sourceDescription: 'Source description for the admin review draft',
  classification: 'clear',
  version: 1,
};

export const REVIEW_REPEAT_DRAFT_ROUTINE: CatalogFixtureRoutine = {
  id: REVIEW_REPEAT_DRAFT_ROUTINE_ID,
  youtubeVideoId: 'repeatDraft',
  channelId: CHANNEL_ID,
  title: REVIEW_REPEAT_DRAFT_ROUTINE_TITLE,
  channel: PUBLISHED_ROUTINE_CHANNEL,
  durationSeconds: REVIEW_REPEAT_DRAFT_DURATION_SECONDS,
  status: 'draft',
  sourceStatus: 'available',
  sourceTitle: 'Repeat Publish Source',
  sourceDescription: 'Source description for the repeat publish draft',
  classification: 'clear',
  version: 1,
};

export const REVIEW_CONCURRENCY_DRAFT_ROUTINE: CatalogFixtureRoutine = {
  id: REVIEW_CONCURRENCY_DRAFT_ROUTINE_ID,
  youtubeVideoId: 'concDraft01',
  channelId: CHANNEL_ID,
  title: REVIEW_CONCURRENCY_DRAFT_ROUTINE_TITLE,
  channel: PUBLISHED_ROUTINE_CHANNEL,
  durationSeconds: REVIEW_CONCURRENCY_DRAFT_DURATION_SECONDS,
  status: 'draft',
  sourceStatus: 'available',
  sourceTitle: 'Concurrent Review Source',
  sourceDescription: 'Source description for the concurrent review draft',
  classification: 'clear',
  version: 1,
};

export const REVIEW_WHITESPACE_TITLE_ROUTINE: CatalogFixtureRoutine = {
  id: REVIEW_WHITESPACE_TITLE_ROUTINE_ID,
  youtubeVideoId: 'invalidTtl1',
  channelId: CHANNEL_ID,
  title: REVIEW_WHITESPACE_TITLE_ROUTINE_TITLE,
  channel: PUBLISHED_ROUTINE_CHANNEL,
  durationSeconds: REVIEW_WHITESPACE_TITLE_DURATION_SECONDS,
  status: 'draft',
  sourceStatus: 'available',
  sourceTitle: 'Source Title Without Editorial Title',
  sourceDescription: 'A source title is present but the editorial title is blank',
  classification: 'clear',
  version: 1,
};

export const REVIEW_MISSING_IDENTITY_ROUTINE: CatalogFixtureRoutine = {
  id: REVIEW_MISSING_IDENTITY_ROUTINE_ID,
  youtubeVideoId: '',
  channelId: CHANNEL_ID,
  title: REVIEW_MISSING_IDENTITY_ROUTINE_TITLE,
  channel: PUBLISHED_ROUTINE_CHANNEL,
  durationSeconds: REVIEW_MISSING_IDENTITY_DURATION_SECONDS,
  status: 'draft',
  sourceStatus: 'available',
  sourceTitle: 'Missing Source Identity Source',
  sourceDescription: 'No YouTube video identity is available',
  classification: 'uncertain',
  version: 1,
};

export const REVIEW_NON_POSITIVE_DURATION_ROUTINE: CatalogFixtureRoutine = {
  id: REVIEW_NON_POSITIVE_DURATION_ROUTINE_ID,
  youtubeVideoId: 'zeroDurDft1',
  channelId: CHANNEL_ID,
  title: REVIEW_NON_POSITIVE_DURATION_ROUTINE_TITLE,
  channel: PUBLISHED_ROUTINE_CHANNEL,
  durationSeconds: REVIEW_NON_POSITIVE_DURATION_SECONDS,
  status: 'draft',
  sourceStatus: 'available',
  sourceTitle: 'Non Positive Duration Source',
  sourceDescription: 'The source duration is not positive',
  classification: 'uncertain',
  version: 1,
};

export const REVIEW_UNLINKED_CHANNEL_ROUTINE: CatalogFixtureRoutine = {
  id: REVIEW_UNLINKED_CHANNEL_ROUTINE_ID,
  youtubeVideoId: 'unlinkedVid',
  channelId: REVIEW_SEED_CHANNEL_ID,
  title: REVIEW_UNLINKED_CHANNEL_ROUTINE_TITLE,
  channel: REVIEW_SEED_CHANNEL.displayName,
  durationSeconds: REVIEW_UNLINKED_CHANNEL_DURATION_SECONDS,
  status: 'draft',
  sourceStatus: 'available',
  sourceTitle: 'Unlinked Channel Source',
  sourceDescription: 'The source channel has no YouTube channel identity',
  classification: 'clear',
  version: 1,
};

export const REVIEW_INVALID_ROUTINES: CatalogFixtureRoutine[] = [
  REVIEW_WHITESPACE_TITLE_ROUTINE,
  REVIEW_MISSING_IDENTITY_ROUTINE,
  REVIEW_NON_POSITIVE_DURATION_ROUTINE,
  REVIEW_UNLINKED_CHANNEL_ROUTINE,
];

export const REVIEW_SEED_ROUTINES: CatalogFixtureRoutine[] = [
  REVIEW_DRAFT_ROUTINE,
  REVIEW_REPEAT_DRAFT_ROUTINE,
  REVIEW_CONCURRENCY_DRAFT_ROUTINE,
  ...REVIEW_INVALID_ROUTINES,
];

export const REVIEW_SEED_ROUTINE_TAGS: CatalogFixtureRoutineTag[] = [
  { routineId: REVIEW_DRAFT_ROUTINE_ID, tagId: HIPS_TAG.id },
  { routineId: REVIEW_REPEAT_DRAFT_ROUTINE_ID, tagId: HIPS_TAG.id },
  { routineId: REVIEW_CONCURRENCY_DRAFT_ROUTINE_ID, tagId: HIPS_TAG.id },
];

export const YOGA_TAG: CatalogFixtureTag = {
  id: 'e0000000-0000-4000-8000-000000000001',
  kind: 'discipline',
  name: 'Yoga',
  slug: 'yoga',
  parentId: null,
};

export const STRETCHING_TAG: CatalogFixtureTag = {
  id: 'e0000000-0000-4000-8000-000000000002',
  kind: 'discipline',
  name: 'Stretching',
  slug: 'stretching',
  parentId: null,
};

export const COMBINATION_TAG: CatalogFixtureTag = {
  id: 'e0000000-0000-4000-8000-000000000003',
  kind: 'discipline',
  name: 'Combination',
  slug: 'combination',
  parentId: null,
};

export const INTERMEDIATE_TAG: CatalogFixtureTag = {
  id: 'e0000000-0000-4000-8000-000000000004',
  kind: 'experience_level',
  name: 'Intermediate',
  slug: 'intermediate',
  parentId: null,
};

export const ADVANCED_TAG: CatalogFixtureTag = {
  id: 'e0000000-0000-4000-8000-000000000005',
  kind: 'experience_level',
  name: 'Advanced',
  slug: 'advanced',
  parentId: null,
};

export const BLOCKS_TAG: CatalogFixtureTag = {
  id: 'e0000000-0000-4000-8000-000000000006',
  kind: 'equipment',
  name: 'Blocks',
  slug: 'blocks',
  parentId: null,
};

export const STRAP_TAG: CatalogFixtureTag = {
  id: 'e0000000-0000-4000-8000-000000000007',
  kind: 'equipment',
  name: 'Strap',
  slug: 'strap',
  parentId: null,
};

export const DISCIPLINE_TAGS: CatalogFixtureTag[] = [
  REVIEW_MOBILITY_TAG,
  YOGA_TAG,
  STRETCHING_TAG,
  COMBINATION_TAG,
];

export const EXPERIENCE_LEVEL_TAGS: CatalogFixtureTag[] = [
  REVIEW_BEGINNER_TAG,
  INTERMEDIATE_TAG,
  ADVANCED_TAG,
];

export const EQUIPMENT_TAGS: CatalogFixtureTag[] = [REVIEW_MAT_TAG, BLOCKS_TAG, STRAP_TAG];

export const SEEDED_FACET_TAGS: CatalogFixtureTag[] = [
  YOGA_TAG,
  STRETCHING_TAG,
  COMBINATION_TAG,
  INTERMEDIATE_TAG,
  ADVANCED_TAG,
  BLOCKS_TAG,
  STRAP_TAG,
];

export const UNSPECIFIED_FACET_ROUTINE_ID = '10000000-0000-4000-8000-000000000026';

export const DISCIPLINE_ROUTINE_IDS: Record<string, string[]> = {
  mobility: [
    '10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000004',
    '10000000-0000-4000-8000-000000000005',
    '10000000-0000-4000-8000-000000000006',
    '10000000-0000-4000-8000-000000000007',
    '10000000-0000-4000-8000-000000000008',
    '10000000-0000-4000-8000-000000000009',
  ],
  yoga: [
    '10000000-0000-4000-8000-000000000010',
    '10000000-0000-4000-8000-000000000011',
    '10000000-0000-4000-8000-000000000012',
    '10000000-0000-4000-8000-000000000013',
    PUBLISHED_ROUTINE_ID,
    '10000000-0000-4000-8000-000000000015',
  ],
  stretching: [
    '10000000-0000-4000-8000-000000000016',
    '10000000-0000-4000-8000-000000000017',
    '10000000-0000-4000-8000-000000000018',
    '10000000-0000-4000-8000-000000000019',
    '10000000-0000-4000-8000-000000000020',
  ],
  combination: [
    '10000000-0000-4000-8000-000000000021',
    '10000000-0000-4000-8000-000000000022',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '10000000-0000-4000-8000-000000000025',
  ],
};

export const EXPERIENCE_LEVEL_ROUTINE_IDS: Record<string, string[]> = {
  beginner: [
    '10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000004',
    '10000000-0000-4000-8000-000000000005',
    '10000000-0000-4000-8000-000000000006',
    '10000000-0000-4000-8000-000000000007',
    '10000000-0000-4000-8000-000000000008',
    '10000000-0000-4000-8000-000000000009',
  ],
  intermediate: [
    '10000000-0000-4000-8000-000000000010',
    '10000000-0000-4000-8000-000000000011',
    '10000000-0000-4000-8000-000000000012',
    '10000000-0000-4000-8000-000000000013',
    PUBLISHED_ROUTINE_ID,
    '10000000-0000-4000-8000-000000000015',
    '10000000-0000-4000-8000-000000000016',
    '10000000-0000-4000-8000-000000000017',
  ],
  advanced: [
    '10000000-0000-4000-8000-000000000018',
    '10000000-0000-4000-8000-000000000019',
    '10000000-0000-4000-8000-000000000020',
    '10000000-0000-4000-8000-000000000021',
    '10000000-0000-4000-8000-000000000022',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '10000000-0000-4000-8000-000000000025',
  ],
};

export const EQUIPMENT_ROUTINE_IDS: Record<string, string[]> = {
  mat: [
    '10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000004',
    '10000000-0000-4000-8000-000000000005',
    '10000000-0000-4000-8000-000000000006',
    '10000000-0000-4000-8000-000000000019',
    '10000000-0000-4000-8000-000000000020',
    '10000000-0000-4000-8000-000000000021',
  ],
  blocks: [
    '10000000-0000-4000-8000-000000000007',
    '10000000-0000-4000-8000-000000000008',
    '10000000-0000-4000-8000-000000000009',
    '10000000-0000-4000-8000-000000000010',
    '10000000-0000-4000-8000-000000000011',
    '10000000-0000-4000-8000-000000000012',
    '10000000-0000-4000-8000-000000000013',
    '10000000-0000-4000-8000-000000000022',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  ],
  strap: [
    PUBLISHED_ROUTINE_ID,
    '10000000-0000-4000-8000-000000000015',
    '10000000-0000-4000-8000-000000000016',
    '10000000-0000-4000-8000-000000000017',
    '10000000-0000-4000-8000-000000000018',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '10000000-0000-4000-8000-000000000025',
  ],
};

const disciplineTagIdsBySlug: Record<string, string> = {
  mobility: REVIEW_MOBILITY_TAG.id,
  yoga: YOGA_TAG.id,
  stretching: STRETCHING_TAG.id,
  combination: COMBINATION_TAG.id,
};

const experienceLevelTagIdsBySlug: Record<string, string> = {
  beginner: REVIEW_BEGINNER_TAG.id,
  intermediate: INTERMEDIATE_TAG.id,
  advanced: ADVANCED_TAG.id,
};

const equipmentTagIdsBySlug: Record<string, string> = {
  mat: REVIEW_MAT_TAG.id,
  blocks: BLOCKS_TAG.id,
  strap: STRAP_TAG.id,
};

function facetAssignments(
  routineIdsBySlug: Record<string, string[]>,
  tagIdsBySlug: Record<string, string>,
): CatalogFixtureRoutineTag[] {
  return Object.entries(routineIdsBySlug).flatMap(([slug, routineIds]) =>
    routineIds.map((routineId) => ({ routineId, tagId: tagIdsBySlug[slug] })),
  );
}

export const ROUTINE_FACET_TAGS: CatalogFixtureRoutineTag[] = [
  ...facetAssignments(DISCIPLINE_ROUTINE_IDS, disciplineTagIdsBySlug),
  ...facetAssignments(EXPERIENCE_LEVEL_ROUTINE_IDS, experienceLevelTagIdsBySlug),
  ...facetAssignments(EQUIPMENT_ROUTINE_IDS, equipmentTagIdsBySlug),
  { routineId: DRAFT_ROUTINE_ID, tagId: REVIEW_MOBILITY_TAG.id },
  { routineId: UNPUBLISHED_ROUTINE_ID, tagId: REVIEW_MOBILITY_TAG.id },
  { routineId: UNAVAILABLE_ROUTINE_ID, tagId: REVIEW_MOBILITY_TAG.id },
  { routineId: DRAFT_ROUTINE_ID, tagId: REVIEW_BEGINNER_TAG.id },
  { routineId: UNPUBLISHED_ROUTINE_ID, tagId: REVIEW_BEGINNER_TAG.id },
  { routineId: UNAVAILABLE_ROUTINE_ID, tagId: REVIEW_BEGINNER_TAG.id },
  { routineId: DRAFT_ROUTINE_ID, tagId: REVIEW_MAT_TAG.id },
  { routineId: UNPUBLISHED_ROUTINE_ID, tagId: REVIEW_MAT_TAG.id },
  { routineId: UNAVAILABLE_ROUTINE_ID, tagId: REVIEW_MAT_TAG.id },
];

export const SEEDED_TAG_ALIASES: CatalogFixtureTagAlias[] = [
  { tagId: FULL_BODY_TAG.id, alias: 'full body' },
  { tagId: UPPER_BODY_TAG.id, alias: 'upper body' },
  { tagId: LOWER_BODY_TAG.id, alias: 'lower body' },
  { tagId: HIPS_TAG.id, alias: 'hips' },
  { tagId: HAMSTRINGS_TAG.id, alias: 'hamstring' },
  { tagId: HAMSTRINGS_TAG.id, alias: 'hamstrings' },
  { tagId: SHOULDERS_TAG.id, alias: 'shoulder' },
  { tagId: SHOULDERS_TAG.id, alias: 'shoulders' },
  { tagId: NECK_TAG.id, alias: 'neck' },
  { tagId: CORE_TAG.id, alias: 'core' },
  { tagId: CORE_TAG.id, alias: 'core strength' },
  { tagId: CORE_TAG.id, alias: 'abdominal' },
  { tagId: CORE_TAG.id, alias: 'abdominals' },
  { tagId: CORE_TAG.id, alias: 'abs' },
  { tagId: BACK_TAG.id, alias: 'back' },
  { tagId: HIP_FLEXORS_TAG.id, alias: 'hip flexor' },
  { tagId: HIP_FLEXORS_TAG.id, alias: 'hip flexors' },
  { tagId: REVIEW_MOBILITY_TAG.id, alias: 'mobility' },
  { tagId: YOGA_TAG.id, alias: 'yoga' },
  { tagId: STRETCHING_TAG.id, alias: 'stretching' },
  { tagId: COMBINATION_TAG.id, alias: 'combination' },
  { tagId: REVIEW_BEGINNER_TAG.id, alias: 'beginner' },
  { tagId: INTERMEDIATE_TAG.id, alias: 'intermediate' },
  { tagId: ADVANCED_TAG.id, alias: 'advanced' },
  { tagId: REVIEW_MAT_TAG.id, alias: 'mat' },
  { tagId: BLOCKS_TAG.id, alias: 'block' },
  { tagId: BLOCKS_TAG.id, alias: 'blocks' },
  { tagId: BLOCKS_TAG.id, alias: 'yoga block' },
  { tagId: BLOCKS_TAG.id, alias: 'yoga blocks' },
  { tagId: STRAP_TAG.id, alias: 'strap' },
];

export const SEEDED_CHANNELS = CHANNELS;
export const SEEDED_ROUTINES = [...PUBLISHED_ROUTINES, ...NON_PUBLIC_ROUTINES];
export const SEEDED_TAGS = [...BODY_FOCUS_TAGS, ...SEEDED_FACET_TAGS];
export const SEEDED_ROUTINE_TAGS = [...ROUTINE_BODY_FOCUS_TAGS, ...ROUTINE_FACET_TAGS];
