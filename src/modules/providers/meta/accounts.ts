import { z } from 'zod';

import { logger } from '@/shared/lib/logger';

import { NoAccountsError } from '../errors';
import {
  ProviderError,
  type AuthorizedAccount,
  type ExternalProfile,
  type TokenSet,
} from '../types';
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

function pageProfile(page: Pick<Page, 'id' | 'name' | 'link'>): ExternalProfile {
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

/** The pages that can be connected. Fails with the reason when there are none. */
function usablePages(pages: Page[], platform: 'instagram' | 'facebook') {
  if (pages.length === 0) throw new NoAccountsError('Meta returned no Pages');
  // A Page listed without its token cannot be read.
  const readable = pages.flatMap(({ access_token: accessToken, ...page }) =>
    accessToken ? [{ ...page, accessToken }] : [],
  );
  if (readable.length === 0) {
    throw new NoAccountsError('Meta returned no Page with an access token');
  }
  if (platform === 'facebook') return readable;
  const linked = readable.filter((page) => page.instagram_business_account);
  if (linked.length === 0) {
    throw new NoAccountsError(
      'No accessible Meta Page has a linked professional Instagram account',
    );
  }
  return linked;
}

/** Pages, or the Instagram accounts linked to them. Both are read with the token of the Page. */
export async function fetchAccounts(
  userToken: TokenSet,
  platform: 'instagram' | 'facebook',
): Promise<AuthorizedAccount[]> {
  const params = { fields: PAGE_FIELDS };
  const lists = await pagedGet('me/accounts', params, userToken.accessToken, accountsSchema);
  const pages = usablePages(
    lists.flatMap(({ data }) => data),
    platform,
  );
  const accounts = new Map<string, AuthorizedAccount>();
  let skipped: ProviderError | undefined;
  for (const page of pages) {
    const { accessToken, instagram_business_account: instagram } = page;
    let profile: ExternalProfile;
    try {
      profile =
        platform === 'instagram' && instagram
          ? await fetchInstagramProfile(instagram.id, accessToken)
          : pageProfile(page);
    } catch (error) {
      // A rejected token or a limit affects every account, so going on would only hide it.
      if (!(error instanceof ProviderError) || ['auth', 'rate_limited'].includes(error.kind)) {
        throw error;
      }
      logger.warn('Instagram account skipped when connecting', {
        pageId: page.id,
        reason: error.message,
      });
      skipped = error;
      continue;
    }
    accounts.set(profile.externalId, {
      tokens: {
        accessToken,
        // Not refreshed on its own today, a Page token has no expiry: https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived/
        refreshToken: makePageRefreshToken(userToken.accessToken, page.id),
        scopes: userToken.scopes,
      },
      profile,
    });
  }
  if (accounts.size === 0 && skipped) throw skipped;
  return [...accounts.values()];
}
