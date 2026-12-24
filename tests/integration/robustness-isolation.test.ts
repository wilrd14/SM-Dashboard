import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { actAs, client, createAccount, createUser, deleteUsers } from './helpers/robustness';

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ set: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: async () => undefined,
}));

process.env.APP_URL = 'http://localhost:3000';

const { disconnectAccountAction } = await import('@/modules/accounts/actions');
const { listAccounts } = await import('@/modules/accounts/service');
const { requireUser } = await import('@/modules/auth/session');
const { syncAccountNow } = await import('@/modules/metrics/actions');
const metrics = await import('@/modules/metrics/service');
const { markAllReadAction } = await import('@/modules/notifications/actions');
const notifications = await import('@/modules/notifications/service');
const { updatePreferencesAction } = await import('@/modules/settings/actions');
const startRoute = await import('@/app/api/connect/[platform]/route');
const callbackRoute = await import('@/app/api/connect/[platform]/callback/route');

const ALICE = 'robust-iso-alice';
const BOB = 'robust-iso-bob';
const APP = 'http://localhost:3000';
const emails = { [ALICE]: '', [BOB]: '' };
const accounts = { [ALICE]: '', [BOB]: '' };
// Each user attacks the other one, so a filter that only works for one id cannot pass.
const directions = [
  { me: ALICE, other: BOB },
  { me: BOB, other: ALICE },
] as const;

/** Every row a user owns, so "untouched" means all of it and not only the account. */
async function snapshotOf(userId: string) {
  const [row] = await client`
    select
      (select to_jsonb(u) from "user" u where u.id = ${userId}) as profile,
      (select jsonb_agg(to_jsonb(a) order by a.id) from social_account a
        where a.user_id = ${userId}) as accounts,
      (select jsonb_agg(to_jsonb(m) order by m.id) from account_metric_daily m
        join social_account a on a.id = m.social_account_id where a.user_id = ${userId}) as metrics,
      (select jsonb_agg(to_jsonb(p) order by p.id) from external_post p
        join social_account a on a.id = p.social_account_id where a.user_id = ${userId}) as posts,
      (select count(*)::int from sync_run r
        join social_account a on a.id = r.social_account_id where a.user_id = ${userId}) as runs,
      (select jsonb_agg(to_jsonb(n) order by n.id) from notification n
        where n.user_id = ${userId}) as notifications`;
  return row;
}

async function sessionUserId(): Promise<string> {
  const session = await requireUser({ mode: 'action' });
  if (!session.ok) throw new Error('Expected a session');
  return session.data.user.id;
}

function route(platform: string) {
  return { params: Promise.resolve({ platform }) };
}

async function startConnect(query = '') {
  return startRoute.GET(new NextRequest(`${APP}/api/connect/mock${query}`), route('mock'));
}

async function finishConnect(started: Awaited<ReturnType<typeof startConnect>>) {
  const cookie = `oauth_state=${started.cookies.get('oauth_state')?.value}`;
  const url = started.headers.get('location') ?? '';
  return callbackRoute.GET(new NextRequest(url, { headers: { cookie } }), route('mock'));
}

beforeEach(async () => {
  for (const id of [ALICE, BOB] as const) {
    emails[id] = await createUser(id);
    // The handle the mock network returns on connect: both users own the same external account.
    accounts[id] = await createAccount(id, 'demo');
    await client`insert into account_metric_daily
      (social_account_id, date, followers, impressions, reach, engagements)
      values (${accounts[id]}, (now() at time zone 'utc')::date,
        ${id === ALICE ? 111 : 222}, 1000, 500, 50)`;
    await client`insert into external_post
      (social_account_id, external_id, published_at, caption, permalink, media_type)
      values (${accounts[id]}, 'post', now(), ${`secret of ${id}`}, 'https://example.com/p', 'text')`;
    await notifications.notify(id, 'sync_failed', `notice of ${id}`, '/accounts');
  }
});

afterAll(async () => {
  await deleteUsers(ALICE, BOB);
  await client.end();
});

describe.each(directions)('server actions as $me', ({ me, other }) => {
  beforeEach(async () => {
    actAs(emails[me]);
    expect(await sessionUserId()).toBe(me);
  });

  it.each([
    ['disconnectAccountAction', disconnectAccountAction],
    ['syncAccountNow', syncAccountNow],
  ])("%s answers NOT_FOUND for the other user's account and changes nothing", async (_n, act) => {
    const before = await snapshotOf(other);
    const foreign = await act({ accountId: accounts[other] });
    const missing = await act({ accountId: '8a1f2f4e-1d3c-4b5a-9e6f-7a8b9c0d1e2f' });

    expect(foreign).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    // Same answer as an id that does not exist, so ids of other users cannot be probed.
    expect(foreign).toEqual(missing);
    expect(await snapshotOf(other)).toEqual(before);
    // The same call works on an own account: the refusal is about ownership.
    expect(await act({ accountId: accounts[me] })).toMatchObject({ ok: true });
    expect(await snapshotOf(other)).toEqual(before);
  });

  it.each([
    null,
    undefined,
    {},
    { accountId: '' },
    { accountId: null },
    { accountId: ["' or 1=1"] },
  ])('actions with an id answer VALIDATION for %j', async (input) => {
    const expected = { ok: false, error: { code: 'VALIDATION' } };
    expect(await disconnectAccountAction(input)).toMatchObject(expected);
    expect(await syncAccountNow(input)).toMatchObject(expected);
  });

  it('markAllReadAction and updatePreferencesAction only change the caller', async () => {
    const before = await snapshotOf(other);
    expect(await markAllReadAction()).toEqual({ ok: true, data: { updated: 1 } });
    // Extra ids in the payload must not redirect the write.
    const result = await updatePreferencesAction({
      theme: 'dark',
      timezone: 'Asia/Tokyo',
      id: other,
      userId: other,
    });
    expect(result).toEqual({ ok: true, data: { theme: 'dark', timezone: 'Asia/Tokyo' } });
    expect(await snapshotOf(other)).toEqual(before);
    expect((await snapshotOf(me))?.profile).toMatchObject({ theme: 'dark' });
  });
});

describe.each(directions)('connect handlers as $me', ({ me, other }) => {
  beforeEach(() => actAs(emails[me]));

  it("start answers not_found for the other user's account and sets no cookie", async () => {
    const response = await startConnect(`?accountId=${accounts[other]}`);
    expect(response.headers.get('location')).toBe(`${APP}/accounts?error=not_found`);
    expect(response.headers.get('set-cookie')).toBeNull();
    const own = await startConnect(`?accountId=${accounts[me]}`);
    expect(own.headers.get('location')).toContain('/api/connect/mock/callback');
  });

  it("callback rejects a state cookie issued to the other user's session", async () => {
    actAs(emails[other]);
    const started = await startConnect(`?accountId=${accounts[other]}`);
    actAs(emails[me]);
    const before = [await snapshotOf(me), await snapshotOf(other)];
    const response = await finishConnect(started);
    expect(response.headers.get('location')).toBe(`${APP}/accounts?error=oauth_state`);
    expect([await snapshotOf(me), await snapshotOf(other)]).toEqual(before);
  });

  it('callback on an external account both users have only updates the caller', async () => {
    const before = await snapshotOf(other);
    const response = await finishConnect(await startConnect());
    expect(response.headers.get('location')).toBe(`${APP}/accounts?connected=${accounts[me]}`);
    expect(await snapshotOf(other)).toEqual(before);
  });
});

describe.each(directions)('page reads as $me', ({ me, other }) => {
  it('return own data only, whatever ids the URL carries', async () => {
    actAs(emails[me]);
    const userId = await sessionUserId();
    const foreignId = accounts[other];
    const followers = me === ALICE ? 111 : 222;

    const dashboard = await metrics.getDashboard(userId, { range: '7' });
    expect(dashboard.ok && dashboard.data.kpis.followers.value).toBe(followers);
    const posts = await metrics.getPublishedPosts(userId, {});
    expect(posts.ok && posts.data.items.map((post) => post.accountId)).toEqual([accounts[me]]);
    const filtered = await metrics.getPublishedPosts(userId, { accountId: foreignId });
    expect(filtered.ok && [filtered.data.total, filtered.data.items]).toEqual([0, []]);

    const own = await metrics.getAccountDetail(userId, accounts[me], {});
    expect(own.ok && own.data.account.followers).toBe(followers);
    const foreign = await metrics.getAccountDetail(userId, foreignId, {});
    expect(foreign).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });

    const listed = await listAccounts(userId);
    const recent = await notifications.listRecent(userId);
    expect(recent.map((row) => row.message)).toEqual([`notice of ${me}`]);
    expect(await notifications.countUnread(userId)).toBe(1);

    const everything = JSON.stringify([dashboard, posts, own, listed, recent]);
    expect(everything).toContain(accounts[me]);
    expect(everything).not.toContain(foreignId);
    expect(everything).not.toContain(other);
    // RNF-01: no read that feeds the UI carries a token column.
    expect(everything).not.toMatch(/token|v1:/i);
  });
});
