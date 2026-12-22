import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';

import analytics from '@/modules/providers/youtube/__fixtures__/analytics.json';
import channel from '@/modules/providers/youtube/__fixtures__/channel.json';
import errors from '@/modules/providers/youtube/__fixtures__/errors.json';
import uploads from '@/modules/providers/youtube/__fixtures__/uploads-page-3.json';
import videos from '@/modules/providers/youtube/__fixtures__/videos.json';

import { client, createAccount, createUser, deleteUsers } from './helpers/robustness';

const { getEnv } = await import('@/shared/config/env');
const { getAccountDetail } = await import('@/modules/metrics/service');
const { syncAccount } = await import('@/modules/metrics/sync-service');

const USER = 'sync-youtube';
let accountId = '';

/** Fakes Google: every request answers from here, so none reaches the network. */
function stubGoogle(reports: { status: number; body: unknown }) {
  const today = new Date().toISOString();
  const bodies: Record<string, unknown> = {
    channels: channel,
    playlistItems: {
      items: uploads.items.map(({ contentDetails }) => ({
        contentDetails: { ...contentDetails, videoPublishedAt: today },
      })),
    },
    videos: {
      items: videos.items.slice(0, 1).map((video) => ({
        ...video,
        snippet: { ...video.snippet, publishedAt: today },
      })),
    },
  };
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const route = new URL(input).pathname.split('/').at(-1) ?? '';
    return route === 'reports'
      ? Response.json(reports.body, { status: reports.status })
      : Response.json(bodies[route]);
  });
}

beforeEach(async () => {
  Object.assign(getEnv(), { GOOGLE_CLIENT_ID: 'fixture', GOOGLE_CLIENT_SECRET: 'fixture' });
  await createUser(USER);
  accountId = await createAccount(USER, 'canal');
  await client`update social_account set platform = 'youtube' where id = ${accountId}`;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await deleteUsers(USER);
  await client.end();
});

it('shows the views of a channel and its videos as impressions, with their rate', async () => {
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  stubGoogle({ status: 200, body: { ...analytics, rows: [[yesterday, 1, 300, 20, 3]] } });
  expect((await syncAccount(accountId, 'connect')).ok).toBe(true);

  const detail = await getAccountDetail(USER, accountId, {});
  if (!detail.ok) throw new Error(detail.error.code);
  const { account, topPosts } = detail.data;
  expect(account).toMatchObject({ impressions: 300, reach: null, engagementRate: 24 / 300 });
  expect(topPosts).toMatchObject([{ impressions: 1500, engagementRate: 120 / 1500 }]);
});

it.each([
  ['CONSUMER_SUSPENDED', 'active', 'PROVIDER_PERMANENT'],
  ['CONSUMER_INVALID', 'active', 'PROVIDER_PERMANENT'],
  ['ACCESS_TOKEN_SCOPE_INSUFFICIENT', 'needs_reauth', 'PROVIDER_AUTH'],
])('leaves the account of a forbidden %s as %s', async (reason, status, code) => {
  const error = { ...errors.forbidden.error, details: [{ reason }] };
  stubGoogle({ status: 403, body: { error } });
  const result = await syncAccount(accountId, 'cron');
  expect(!result.ok && result.error.code).toBe(code);
  const [row] = await client`select status from social_account where id = ${accountId}`;
  expect(row?.status).toBe(status);
});
