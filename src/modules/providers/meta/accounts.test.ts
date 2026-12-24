import { describe, expect, it, vi } from 'vitest';

import { logger } from '@/shared/lib/logger';

import { NoAccountsError } from '../errors';
import { facebookProvider, instagramProvider } from '.';
import permissions from './__fixtures__/permissions.json';
import { callsTo, failure, reply, setupFakeMeta } from './test-helpers';

vi.mock('@/shared/config/env', async () => {
  const { env } = await import('./test-helpers');
  return { getEnv: () => env.current };
});

function connect(provider: typeof facebookProvider) {
  return provider.exchangeCode({
    code: 'fixture-code',
    redirectUri: 'https://app.test/callback',
    codeVerifier: 'ignored',
  });
}

function page(n: number, extra: object = {}) {
  return {
    id: `page-${n}`,
    name: `Page ${n}`,
    access_token: `fixture-page-${n}`,
    instagram_business_account: { id: `ig-${n}` },
    ...extra,
  };
}

function metaError(code: number) {
  return { status: 400, body: { error: { code, message: 'private text' } } };
}

setupFakeMeta();

describe('connecting several Instagram accounts', () => {
  function replyWithThree(second: Parameters<typeof reply>[1]): void {
    reply('me/accounts', { body: { data: [page(1), page(2), page(3)] } });
    reply('/ig-1', { body: { id: 'ig-1' } });
    reply('/ig-2', second);
    reply('/ig-3', { body: { id: 'ig-3' } });
  }

  it.each([
    ['is refused', metaError(100), 'HTTP 400 code:100'],
    ['fails for a while', metaError(2), 'HTTP 400 code:2'],
    ['is not what was expected', { body: {} }, 'Unexpected response from Meta'],
  ])('keeps the others when the profile of one %s', async (_, answer, reason) => {
    replyWithThree(answer);
    const result = await connect(instagramProvider);
    expect(result.map(({ profile }) => profile.externalId)).toEqual(['ig-1', 'ig-3']);
    expect(vi.mocked(logger.warn).mock.calls).toEqual([
      ['Instagram account skipped when connecting', { pageId: 'page-2', reason }],
    ]);
  });

  it.each([
    [190, 'auth'],
    [4, 'rate_limited'],
  ])('stops at code %i, which affects them all', async (code, kind) => {
    replyWithThree(metaError(code));
    expect((await failure(connect(instagramProvider))).kind).toBe(kind);
  });

  it('fails with the reason when none can be read', async () => {
    replyWithThree(metaError(2));
    reply('/ig-1', metaError(2));
    reply('/ig-3', metaError(2));
    expect(await failure(connect(instagramProvider))).toMatchObject({
      kind: 'temporary',
      message: 'HTTP 400 code:2',
    });
  });
});

it.each(['', 'not a url'])(
  'connects a Page and an Instagram account with the URL "%s"',
  async (url) => {
    reply('me/accounts', { body: { data: [page(1, { link: url })] } });
    reply('/ig-1', { body: { id: 'ig-1', username: 'one', profile_picture_url: url } });
    const [facebook] = await connect(facebookProvider);
    expect(facebook?.profile.profileUrl).toBe('https://www.facebook.com/page-1');
    const [instagram] = await connect(instagramProvider);
    expect(instagram?.profile).toMatchObject({ externalId: 'ig-1', avatarUrl: undefined });
  },
);

it('connects every Page even if one has optional fields that are null', async () => {
  const odd = { name: null, link: null, instagram_business_account: null };
  reply('me/accounts', {
    body: { data: [page(1, odd), page(2), page(3, { access_token: null })] },
  });
  reply('/ig-2', { body: { id: 'ig-2', username: 'two', name: null } });
  const pages = await connect(facebookProvider);
  expect(pages.map(({ profile }) => profile.displayName)).toEqual(['page-1', 'Page 2']);
  const [instagram, ...others] = await connect(instagramProvider);
  expect(instagram?.profile).toMatchObject({ externalId: 'ig-2', displayName: 'two' });
  expect(others).toEqual([]);
});

describe('granted permissions', () => {
  function replyWithout(names: string[], status: string): void {
    const data = permissions.data.map((entry) =>
      names.includes(entry.permission) ? { ...entry, status } : entry,
    );
    reply('me/permissions', { body: { data } });
  }

  const FACEBOOK_ONLY = ['pages_read_user_content', 'read_insights'];
  const INSTAGRAM_ONLY = ['instagram_basic', 'instagram_manage_insights'];
  const SHARED = ['pages_show_list', 'pages_read_engagement'];

  it.each([
    ['Facebook', facebookProvider, INSTAGRAM_ONLY, [...SHARED, ...FACEBOOK_ONLY]],
    ['Instagram', instagramProvider, FACEBOOK_ONLY, [...SHARED, ...INSTAGRAM_ONLY]],
  ])('saves only the granted ones, enough for %s', async (_, provider, declined, granted) => {
    replyWithout(declined, 'declined');
    const [account] = await connect(provider);
    expect(account?.tokens.scopes).toEqual(granted);
    expect(new Headers(callsTo('me/permissions')[0]?.init.headers).get('authorization')).toBe(
      'Bearer fixture-long',
    );
  });

  it.each([
    ['Facebook', facebookProvider, [...SHARED, ...FACEBOOK_ONLY]],
    ['Instagram', instagramProvider, [...SHARED, ...INSTAGRAM_ONLY]],
  ])('names the ones that %s needs and are missing', async (_, provider, needed) => {
    for (const name of needed) {
      replyWithout([name], 'declined');
      expect(await failure(connect(provider))).toMatchObject({
        kind: 'auth',
        message: `Meta permissions not granted: ${name}`,
      });
    }
    replyWithout(needed, 'expired');
    expect((await failure(connect(provider))).message).toBe(
      `Meta permissions not granted: ${needed.join(', ')}`,
    );
    reply('me/permissions', { body: { data: [] } });
    expect((await failure(connect(provider))).kind).toBe('auth');
    expect(callsTo('me/accounts')).toHaveLength(0);
  });
});

describe('connecting without usable accounts', () => {
  it('does not take an answer without a list for an empty one', async () => {
    reply('me/accounts', { body: {} });
    const error = await failure(connect(facebookProvider));
    expect(error).toMatchObject({ kind: 'permanent', message: 'Unexpected response from Meta' });
    expect(error).not.toBeInstanceOf(NoAccountsError);
  });

  const noToken = { access_token: undefined };
  const noInstagram = { instagram_business_account: undefined };

  it.each([
    ['there are no Pages (Facebook)', facebookProvider, [], 'Meta returned no Pages'],
    ['there are no Pages (Instagram)', instagramProvider, [], 'Meta returned no Pages'],
    [
      'no Page has a token (Facebook)',
      facebookProvider,
      [page(1, noToken)],
      'Meta returned no Page with an access token',
    ],
    [
      'no Page has a token (Instagram)',
      instagramProvider,
      [page(1, noToken)],
      'Meta returned no Page with an access token',
    ],
    [
      'no Page has Instagram',
      instagramProvider,
      [page(1, noInstagram), page(2, noToken)],
      'No accessible Meta Page has a linked professional Instagram account',
    ],
  ])('explains that %s', async (_, provider, data, message) => {
    reply('me/accounts', { body: { data } });
    const error = await failure(connect(provider));
    expect(error).toBeInstanceOf(NoAccountsError);
    expect(error).toMatchObject({ kind: 'permanent', message });
  });
});
