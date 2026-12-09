import type { UploadsPage, YoutubeVideo } from '../../src/lib/server/youtube';

export const FIXTURE_CHANNEL_ID = 'UCfixtureClearChannel001';
export const FIXTURE_OTHER_CHANNEL_ID = 'UCfixtureOtherChannel001';
export const FIXTURE_UPLOADS_PLAYLIST_ID = 'UUfixtureClearChannel001';
export const FIXTURE_OTHER_UPLOADS_PLAYLIST_ID = 'UUfixtureOtherChannel001';

export const FIXTURE_VIDEO_IDS = {
  clear: 'clearVid001',
  uncertain: 'uncertain01',
  malformed: 'malformed01',
  missingTitle: 'missingT001',
  live: 'liveVideo01',
  upcoming: 'upcomingV01',
  zeroDuration: 'zeroDurV001',
  private: 'privateV001',
  deleted: 'deletedV001',
  nonEmbeddable: 'noEmbedV001',
  malicious: 'malicious01',
  paginatedFirst: 'pageOneV001',
  paginatedSecond: 'pageTwoV001',
} as const;

export interface RecordedPlaylistItem {
  id: string;
  snippet: {
    channelId: string;
    title: string;
    description: string;
    liveBroadcastContent: string;
    resourceId: { videoId?: string };
  };
  contentDetails: { videoId?: string };
}

export interface RecordedVideo {
  id: string;
  snippet: {
    channelId: string;
    title: string;
    description: string;
    liveBroadcastContent: string;
  };
  contentDetails: { duration: string };
  status: {
    uploadStatus: string;
    privacyStatus: string;
    embeddable: boolean | null;
  };
}

export interface RecordedUpload {
  playlistItem: RecordedPlaylistItem;
  video?: RecordedVideo;
}

export interface RecordedVideoOverrides {
  liveBroadcastContent?: string;
  uploadStatus?: string;
  privacyStatus?: string;
  embeddable?: boolean | null;
}

export function recordedPlaylistItem(
  channelId: string,
  videoId: string | undefined,
  title: string,
  description: string,
  liveBroadcastContent = 'none',
): RecordedPlaylistItem {
  return {
    id: `playlist-item-${videoId ?? 'missing-identity'}`,
    snippet: {
      channelId,
      title,
      description,
      liveBroadcastContent,
      resourceId: videoId === undefined ? {} : { videoId },
    },
    contentDetails: videoId === undefined ? {} : { videoId },
  };
}

export function recordedVideo(
  channelId: string,
  videoId: string,
  title: string,
  description: string,
  duration: string,
  overrides: RecordedVideoOverrides = {},
): RecordedVideo {
  return {
    id: videoId,
    snippet: {
      channelId,
      title,
      description,
      liveBroadcastContent: overrides.liveBroadcastContent ?? 'none',
    },
    contentDetails: { duration },
    status: {
      uploadStatus: overrides.uploadStatus ?? 'processed',
      privacyStatus: overrides.privacyStatus ?? 'public',
      embeddable: overrides.embeddable ?? true,
    },
  };
}

export function clearUpload(
  channelId = FIXTURE_CHANNEL_ID,
  videoId = FIXTURE_VIDEO_IDS.clear,
): RecordedUpload {
  const title = 'Clear Morning Routine';
  const description = 'A steady flow practice';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, 'PT12M34S'),
  };
}

export function uncertainUpload(
  channelId = FIXTURE_CHANNEL_ID,
  videoId = FIXTURE_VIDEO_IDS.uncertain,
): RecordedUpload {
  const title = 'Quiet Evening Session';
  const description = 'A calm wind down';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, 'PT10M'),
  };
}

export function malformedUpload(
  channelId = FIXTURE_CHANNEL_ID,
  videoId = FIXTURE_VIDEO_IDS.malformed,
): RecordedUpload {
  const title = 'Malformed Duration Routine';
  const description = '';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, 'not-a-duration'),
  };
}

export function missingTitleUpload(
  channelId = FIXTURE_CHANNEL_ID,
  videoId = FIXTURE_VIDEO_IDS.missingTitle,
): RecordedUpload {
  const title = '   ';
  const description = 'Description without a title';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, 'PT5M'),
  };
}

export function missingIdentityUpload(channelId = FIXTURE_CHANNEL_ID): RecordedUpload {
  const title = 'Missing Identity Session';
  const description = 'No video identity is available';
  return {
    playlistItem: recordedPlaylistItem(channelId, undefined, title, description),
  };
}

export function malformedIdentityUpload(
  channelId = FIXTURE_CHANNEL_ID,
  videoId = 'bad-id',
): RecordedUpload {
  const title = 'Malformed Identity Routine';
  const description = '';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, 'PT5M'),
  };
}

export function liveUpload(channelId = FIXTURE_CHANNEL_ID): RecordedUpload {
  const videoId = FIXTURE_VIDEO_IDS.live;
  const title = 'Live Routine Broadcast';
  const description = '';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description, 'live'),
    video: recordedVideo(channelId, videoId, title, description, 'PT5M', {
      liveBroadcastContent: 'live',
    }),
  };
}

export function upcomingUpload(channelId = FIXTURE_CHANNEL_ID): RecordedUpload {
  const videoId = FIXTURE_VIDEO_IDS.upcoming;
  const title = 'Upcoming Routine Broadcast';
  const description = '';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description, 'upcoming'),
    video: recordedVideo(channelId, videoId, title, description, 'PT5M', {
      liveBroadcastContent: 'upcoming',
    }),
  };
}

export function zeroDurationUpload(channelId = FIXTURE_CHANNEL_ID): RecordedUpload {
  const videoId = FIXTURE_VIDEO_IDS.zeroDuration;
  const title = 'Zero Duration Routine';
  const description = '';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, 'PT0S'),
  };
}

export function privateUpload(channelId = FIXTURE_CHANNEL_ID): RecordedUpload {
  const videoId = FIXTURE_VIDEO_IDS.private;
  const title = 'Private Routine';
  const description = '';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, 'PT5M', {
      privacyStatus: 'private',
    }),
  };
}

export function deletedUpload(channelId = FIXTURE_CHANNEL_ID): RecordedUpload {
  const videoId = FIXTURE_VIDEO_IDS.deleted;
  const title = 'Deleted Routine';
  const description = '';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, 'PT5M', {
      uploadStatus: 'deleted',
    }),
  };
}

export function nonEmbeddableUpload(channelId = FIXTURE_CHANNEL_ID): RecordedUpload {
  const videoId = FIXTURE_VIDEO_IDS.nonEmbeddable;
  const title = 'Non Embeddable Routine';
  const description = '';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, 'PT5M', {
      embeddable: false,
    }),
  };
}

export function maliciousUpload(
  channelId = FIXTURE_CHANNEL_ID,
  videoId = FIXTURE_VIDEO_IDS.malicious,
): RecordedUpload {
  const title = "<script>alert('imported')</script> Routine";
  const description = '<img src=x onerror="window.__imported=1"> flow';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, 'PT8M'),
  };
}

export function maliciousInvalidUpload(
  channelId = FIXTURE_CHANNEL_ID,
  videoId = FIXTURE_VIDEO_IDS.malicious,
): RecordedUpload {
  const title = "<script>alert('invalid-import')</script> Routine";
  const description = '<img src=x onerror="window.__invalid=1"> flow';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, 'PT0S'),
  };
}

export function identityConflictUpload(
  playlistChannelId: string,
  videoChannelId: string,
  videoId = 'conflictV01',
): RecordedUpload {
  const title = 'Identity Conflict Routine';
  const description = '';
  return {
    playlistItem: recordedPlaylistItem(playlistChannelId, videoId, title, description),
    video: recordedVideo(videoChannelId, videoId, title, description, 'PT6M'),
  };
}

export function paginatedUploads(
  channelId = FIXTURE_CHANNEL_ID,
  firstVideoId = FIXTURE_VIDEO_IDS.paginatedFirst,
  secondVideoId = FIXTURE_VIDEO_IDS.paginatedSecond,
): RecordedUpload[] {
  const firstTitle = 'Paged Routine One';
  const secondTitle = 'Paged Routine Two';
  return [
    {
      playlistItem: recordedPlaylistItem(channelId, firstVideoId, firstTitle, ''),
      video: recordedVideo(channelId, firstVideoId, firstTitle, '', 'PT5M'),
    },
    {
      playlistItem: recordedPlaylistItem(channelId, secondVideoId, secondTitle, ''),
      video: recordedVideo(channelId, secondVideoId, secondTitle, '', 'PT6M'),
    },
  ];
}

export function asUploadsPage(
  uploads: RecordedUpload[],
  nextPageToken: string | null = null,
): UploadsPage {
  return {
    items: uploads.map(({ playlistItem }) => ({
      playlistItemId: playlistItem.id,
      videoId: playlistItem.contentDetails.videoId,
      channelId: playlistItem.snippet.channelId,
      title: playlistItem.snippet.title,
      description: playlistItem.snippet.description,
      liveBroadcastContent: playlistItem.snippet.liveBroadcastContent,
    })),
    nextPageToken,
  };
}

export function asYoutubeVideos(uploads: RecordedUpload[]): YoutubeVideo[] {
  return uploads.flatMap(({ video }) =>
    video === undefined
      ? []
      : [
          {
            videoId: video.id,
            channelId: video.snippet.channelId,
            title: video.snippet.title,
            description: video.snippet.description,
            duration: video.contentDetails.duration,
            liveBroadcastContent: video.snippet.liveBroadcastContent,
            uploadStatus: video.status.uploadStatus,
            privacyStatus: video.status.privacyStatus,
            embeddable: video.status.embeddable,
          },
        ],
  );
}
