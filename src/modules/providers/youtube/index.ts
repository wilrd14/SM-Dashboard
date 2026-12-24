import { NoAccountsError } from '../errors';
import {
  ProviderError,
  type DailyAccountMetrics,
  type ExternalPostData,
  type ExternalProfile,
  type SocialProvider,
} from '../types';
import { apiGet, NO_CHANNEL } from './api';
import { exchangeCodeForTokens, getAuthorizationUrl, isConfigured, refreshTokens } from './oauth';
import {
  channelSnippetsSchema,
  channelStatusSchema,
  channelUploadsSchema,
  dailyReportSchema,
  uploadsPageSchema,
  videosSchema,
  type Video,
} from './schemas';

// Data API quota: 10,000 units a day for the whole project, reset at midnight Pacific Time. Each
// call below costs 1 unit, and so does each extra page (`search.list` allows only 100 calls a day):
// https://developers.google.com/youtube/v3/determine_quota_cost
//
//   connect                      1  channels
//   sync, up to 50 new videos    4  channels x2 + playlistItems + videos
//   each further page of 50     +2  playlistItems + videos, at most 22 in total
//
// The first sync (90 days) and the next ones (30 days) differ only in the number of pages.
const DATA_API = 'https://youtube.googleapis.com/youtube/v3';
// https://developers.google.com/youtube/v3/docs/channels/list
const CHANNELS_URL = `${DATA_API}/channels`;
// https://developers.google.com/youtube/v3/docs/playlistItems/list
const PLAYLIST_ITEMS_URL = `${DATA_API}/playlistItems`;
// https://developers.google.com/youtube/v3/docs/videos/list
const VIDEOS_URL = `${DATA_API}/videos`;
// https://developers.google.com/youtube/analytics/reference/reports/query
// Its quota is separate, 1 unit per call: https://developers.google.com/youtube/analytics/data_model#quota-usage
const REPORTS_URL = 'https://youtubeanalytics.googleapis.com/v2/reports';

/** Maximum of both playlistItems.list and the ids of videos.list. */
const PAGE_SIZE = '50';
// shortcut: at most 500 videos per sync, raise it if a channel uploads more than that in 90 days.
const MAX_PAGES = 10;

function thumbnailUrl(thumbnails: Video['snippet']['thumbnails']): string | undefined {
  return (thumbnails.medium ?? thumbnails.high ?? thumbnails.default)?.url;
}

function firstChannel<Channel>(items: Channel[], missingMessage: string): Channel {
  const [channel] = items;
  if (!channel) {
    throw new NoAccountsError(missingMessage);
  }
  return channel;
}

async function fetchProfile(accessToken: string): Promise<ExternalProfile> {
  const params = { part: 'snippet', mine: 'true' };
  const { items } = await apiGet(CHANNELS_URL, params, accessToken, channelSnippetsSchema);
  const { id, snippet } = firstChannel(items, NO_CHANNEL);
  return {
    externalId: id,
    handle: snippet.customUrl?.replace(/^@/, '') || snippet.title,
    displayName: snippet.title,
    avatarUrl: thumbnailUrl(snippet.thumbnails),
    profileUrl: `https://www.youtube.com/channel/${id}`,
  };
}

/** Creation date and current subscribers, rounded by YouTube to three significant figures. */
async function fetchChannelStatus(accessToken: string, id: string) {
  const params = { part: 'snippet,statistics', id };
  const { items } = await apiGet(CHANNELS_URL, params, accessToken, channelStatusSchema);
  const { snippet, statistics } = firstChannel(items, 'YouTube channel not found');
  return { createdAt: snippet?.publishedAt, followers: statistics?.subscriberCount };
}

// `en-CA` writes dates as YYYY-MM-DD.
const pacificDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function nextDay(date: string): string {
  return new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10);
}

/**
 * Adds as 0 the days without a row, from the later of `from` and the channel creation up to the
 * last reported day. The docs only say that the report ends on the last day with every metric
 * processed; that an earlier day without a row had no activity is our deduction, not documented:
 * https://developers.google.com/youtube/analytics/reference/reports/query
 */
function fillInactiveDays(
  reported: DailyAccountMetrics[],
  from: string,
  createdAt: Date | undefined,
): DailyAccountMetrics[] {
  const rows = new Map(reported.map((row) => [row.date, row]));
  const days = [...rows.keys()].sort();
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) {
    return [];
  }
  const created = createdAt && pacificDay.format(createdAt);
  const start = created ? (created > from ? created : from) : first;
  for (let date = start; date < last; date = nextDay(date)) {
    if (!rows.has(date)) {
      rows.set(date, { date, impressions: 0, engagements: 0 });
    }
  }
  return [...rows.values()].sort((a, b) => a.date.localeCompare(b.date));
}

async function fetchUploadsPlaylist(accessToken: string, id: string): Promise<string | undefined> {
  const params = { part: 'contentDetails', id };
  const { items } = await apiGet(CHANNELS_URL, params, accessToken, channelUploadsSchema);
  const channel = firstChannel(items, 'YouTube channel not found');
  return channel.contentDetails?.relatedPlaylists?.uploads;
}

/** One page of uploads. A channel that never uploaded has a playlist id that answers 404. */
async function fetchUploadsPage(accessToken: string, playlistId: string, pageToken?: string) {
  const params = {
    part: 'contentDetails',
    playlistId,
    maxResults: PAGE_SIZE,
    ...(pageToken ? { pageToken } : {}),
  };
  try {
    return await apiGet(PLAYLIST_ITEMS_URL, params, accessToken, uploadsPageSchema);
  } catch (error) {
    if (error instanceof ProviderError && error.status === 404) {
      return { items: [], nextPageToken: undefined };
    }
    throw error;
  }
}

/** Private videos and scheduled premieres are in the uploads list but are not published yet. */
function isPublished({ snippet, status }: Video): boolean {
  return status.privacyStatus !== 'private' && snippet.liveBroadcastContent !== 'upcoming';
}

function toPost({ id, snippet, statistics }: Video): ExternalPostData {
  return {
    externalId: id,
    publishedAt: snippet.publishedAt,
    caption: snippet.title,
    permalink: `https://www.youtube.com/watch?v=${id}`,
    mediaType: 'video',
    thumbnailUrl: thumbnailUrl(snippet.thumbnails),
    metrics: {
      impressions: statistics.viewCount,
      views: statistics.viewCount,
      likes: statistics.likeCount,
      comments: statistics.commentCount,
    },
  };
}

export const youtubeProvider: SocialProvider = {
  platform: 'youtube',
  // Views count as impressions (product decision): thumbnail impressions exist only in the
  // asynchronous Reporting API. Channel reports have no daily reach or profile visits:
  // https://developers.google.com/youtube/analytics/channel_reports
  capabilities: {
    metrics: {
      followers: true,
      impressions: true,
      reach: false,
      engagements: true,
      profileViews: false,
    },
  },
  isConfigured,
  getAuthorizationUrl,
  async exchangeCode(p) {
    const tokens = await exchangeCodeForTokens(p);
    return [{ tokens, profile: await fetchProfile(tokens.accessToken) }];
  },
  refreshTokens,

  /**
   * Analytics runs 48 to 72 h late and leaves those days out, so they are not returned either
   * (earlier days without a row are, as 0: see `fillInactiveDays`):
   * https://developers.google.com/youtube/analytics/data_model#data-freshness-and-latency
   * There is no history of the subscriber total, so the current one goes only on the day of the sync.
   * Analytics days run in Pacific Time: https://developers.google.com/youtube/analytics/dimensions
   */
  async fetchDailyMetrics({ accessToken }, externalId, from, to) {
    const report = await apiGet(
      REPORTS_URL,
      {
        ids: `channel==${externalId}`,
        startDate: from,
        endDate: to,
        dimensions: 'day',
        metrics: 'views,likes,comments,shares',
      },
      accessToken,
      dailyReportSchema,
    );
    const { createdAt, followers } = await fetchChannelStatus(accessToken, externalId);
    const reported = report.map(({ day, views, likes, comments, shares }) => ({
      date: day,
      impressions: views,
      engagements: likes + comments + shares,
    }));
    const rows = new Map<string, DailyAccountMetrics>(
      fillInactiveDays(reported, from, createdAt).map((row) => [row.date, row]),
    );
    if (followers !== undefined) {
      rows.set(to, { ...rows.get(to), date: to, followers });
    }
    return [...rows.values()];
  },

  async fetchRecentPosts({ accessToken }, externalId, since) {
    const posts: ExternalPostData[] = [];
    const playlistId = await fetchUploadsPlaylist(accessToken, externalId);
    let pageToken: string | undefined;
    for (let page = 0; playlistId && page < MAX_PAGES; page += 1) {
      const uploads = await fetchUploadsPage(accessToken, playlistId, pageToken);
      const videos = uploads.items.map((item) => item.contentDetails);
      const recent = videos.filter((v) => v.videoPublishedAt && v.videoPublishedAt >= since);
      if (recent.length > 0) {
        const id = recent.map((video) => video.videoId).join(',');
        const params = { part: 'snippet,status,statistics', id };
        const { items } = await apiGet(VIDEOS_URL, params, accessToken, videosSchema);
        posts.push(...items.filter(isPublished).map(toPost));
      }
      pageToken = uploads.nextPageToken;
      // The order is not documented (newest first in practice): stop at a page that is all old.
      const reachedOlder = recent.length === 0 && videos.some((v) => v.videoPublishedAt);
      if (!pageToken || reachedOlder) {
        break;
      }
    }
    return posts;
  },
};
