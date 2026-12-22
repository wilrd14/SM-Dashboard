import { logger } from '@/shared/lib/logger';

import { ProviderError, type ExternalProfile } from '../types';
import { apiGet, encoded, hasNextPage, organizationUrn } from './api';
import { aclPageSchema, networkSizeSchema, organizationSchema } from './schemas';

// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role
const ACLS_PATH = '/organizationAcls';
// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-lookup-api
const ORGANIZATIONS_PATH = '/organizations';
const NETWORK_SIZES_PATH = '/networkSizes';

const PAGE_SIZE = 10;
// shortcut: at most 200 role entries, raise it if one member administers more organizations.
const MAX_PAGES = 20;

const ORGANIZATION_URN = /^urn:li:organization(?:Brand)?:(\d+)$/;

/** Approved ADMINISTRATOR roles only: other roles do not administer the page. */
async function fetchAdministeredIds(accessToken: string): Promise<string[]> {
  const ids = new Set<string>();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = `q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&count=${PAGE_SIZE}&start=${page * PAGE_SIZE}`;
    const { elements, paging } = await apiGet(ACLS_PATH, query, accessToken, aclPageSchema);
    for (const acl of elements) {
      if (
        (acl.role !== undefined && acl.role !== 'ADMINISTRATOR') ||
        (acl.state !== undefined && acl.state !== 'APPROVED')
      ) {
        continue;
      }
      // Showcase pages used urn:li:organizationBrand, now mapped to urn:li:organization.
      const id = ORGANIZATION_URN.exec(acl.organization ?? acl.organizationTarget ?? '')?.[1];
      if (id) {
        ids.add(id);
      }
    }
    if (!hasNextPage(paging) && elements.length < PAGE_SIZE) {
      break;
    }
    if (elements.length === 0) {
      break;
    }
  }
  return [...ids];
}

async function fetchOrganization(accessToken: string, id: string) {
  try {
    return await apiGet(`${ORGANIZATIONS_PATH}/${id}`, '', accessToken, organizationSchema);
  } catch (error) {
    // A page deleted since the role was granted, or that this login cannot read, is left out
    // instead of blocking the others.
    if (error instanceof ProviderError && (error.status === 404 || error.status === 403)) {
      logger.warn('LinkedIn organization left out', { reason: error.message });
      return error;
    }
    throw error;
  }
}

// The Development tier of the Community Management API allows no BATCH_GET calls, so each
// organization is read on its own:
// https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access
export async function fetchAdministeredProfiles(accessToken: string): Promise<ExternalProfile[]> {
  const profiles: ExternalProfile[] = [];
  let forbidden: ProviderError | undefined;
  for (const id of await fetchAdministeredIds(accessToken)) {
    const organization = await fetchOrganization(accessToken, id);
    if (organization instanceof ProviderError) {
      forbidden = organization.status === 403 ? organization : forbidden;
      continue;
    }
    const displayName = organization.localizedName || organization.vanityName || id;
    const handle = organization.vanityName || displayName;
    profiles.push({
      externalId: String(organization.id),
      handle,
      displayName,
      // logoV2 is an image URN, and reading its URL needs a write permission:
      // https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api
      profileUrl: `https://www.linkedin.com/company/${organization.vanityName || id}`,
    });
  }
  // With nothing left to connect, the 403 explains why better than an empty list.
  if (forbidden && profiles.length === 0) {
    throw forbidden;
  }
  return profiles;
}

/** Current total of followers. The follower statistics no longer return it. */
export async function fetchFollowerCount(
  accessToken: string,
  externalId: string,
): Promise<number | undefined> {
  const path = `${NETWORK_SIZES_PATH}/${encoded(organizationUrn(externalId))}`;
  const query = 'edgeType=COMPANY_FOLLOWED_BY_MEMBER';
  return (await apiGet(path, query, accessToken, networkSizeSchema)).firstDegreeSize;
}
