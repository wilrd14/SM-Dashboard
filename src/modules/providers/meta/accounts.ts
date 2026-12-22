import { z } from 'zod';

import type { AuthorizedAccount, ExternalProfile, TokenSet } from '../types';
import { apiGet, pagedGet } from './api';
import { makePageRefreshToken } from './oauth';
import { accountsSchema, instagramProfileSchema } from './schemas';

type Page = z.output<typeof accountsSchema>['data'][number];

// `access_token` must be asked for: with `fields`, Graph API returns only what is listed.
// Pages the user manages, each with its own token and its linked Instagram account:
// https://developers.facebook.com/docs/instagram-api/overview#facebook-login
const PAGE_FIELDS = 'id,name,link,access_token,instagram_business_account';
// https://developers.facebook.com/docs/instagram-api/reference/ig-user
const IG_PROFILE_FIELDS = 'id,username,name,profile_picture_url';

function pageProfile(page: Page): ExternalProfile {
  return {
    externalId: page.id,
    handle: page.name ?? page.id,
    displayName: page.name ?? page.id,
    profileUrl: page.link ?? `https://www.facebook.com/${page.id}`,
  };
}

async function fetchInstagramProfile(id: string, accessToken: string): Promise<ExternalProfile> {
  const params = { fields: IG_PROFILE_FIELDS };
  const profile = await apiGet(id, params, accessToken, instagramProfileSchema);
  return {
    externalId: profile.id,
    handle: profile.username ?? profile.name ?? profile.id,
    displayName: profile.name ?? profile.username ?? profile.id,
    avatarUrl: profile.profile_picture_url,
    profileUrl: `https://www.instagram.com/${profile.username ? `${profile.username}/` : ''}`,
  };
}

/** Pages, or the Instagram accounts linked to them. Both are read with the token of the Page. */
export async function fetchAccounts(
  userToken: TokenSet,
  platform: 'instagram' | 'facebook',
): Promise<AuthorizedAccount[]> {
  const params = { fields: PAGE_FIELDS };
  const pages = await pagedGet('me/accounts', params, userToken.accessToken, accountsSchema);
  const accounts = new Map<string, AuthorizedAccount>();
  for (const page of pages.flatMap(({ data }) => data)) {
    const { access_token: accessToken, instagram_business_account: instagram } = page;
    // A Page listed without its token cannot be read.
    if (!accessToken || (platform === 'instagram' && !instagram)) continue;
    const profile =
      platform === 'instagram' && instagram
        ? await fetchInstagramProfile(instagram.id, accessToken)
        : pageProfile(page);
    accounts.set(profile.externalId, {
      tokens: {
        accessToken,
        refreshToken: makePageRefreshToken(userToken.accessToken, page.id),
        scopes: userToken.scopes,
      },
      profile,
    });
  }
  return [...accounts.values()];
}
