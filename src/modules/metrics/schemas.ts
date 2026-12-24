import { z } from 'zod';

import type { PostSort } from '@/modules/metrics/posts-repository';
import type { Platform } from '@/modules/metrics/repository';
import type { RangeDays } from '@/modules/metrics/types';

// Browsers load this file too, and Zod's faster mode tries `eval`, which the CSP reports.
z.config({ jitless: true });

/** Range used when `range` is missing or not 7, 30 or 90 (PRD RF-05, T-016). */
export const DEFAULT_RANGE: RangeDays = 30;

/** Order used when `sort` or `dir` is missing or unknown: newest posts first. */
export const DEFAULT_POST_SORT: PostSort = { by: 'date', direction: 'desc' };

// A Record keeps this list in step with the Platform union: a missing or extra key fails tsc.
const PLATFORM_KEYS: Record<Platform, true> = {
  instagram: true,
  facebook: true,
  x: true,
  linkedin: true,
  tiktok: true,
  youtube: true,
  mock: true,
};

export const PLATFORMS = Object.keys(PLATFORM_KEYS) as Platform[];

/** Networks that only give a total per post: their daily impressions are what those totals grow. */
export const ESTIMATED_IMPRESSIONS: Platform[] = ['tiktok', 'x'];

const platformSchema = z.enum(PLATFORMS);

// URL params arrive as `string`, `string[]` (repeated key) or `undefined`.
function firstValue(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

const rangeSchema = z
  .preprocess(
    (value) => Number(firstValue(value)),
    z.union([z.literal(7), z.literal(30), z.literal(90)]),
  )
  .catch(DEFAULT_RANGE);

const pageSchema = z
  .preprocess((value) => Number(firstValue(value)), z.number().int().min(1))
  .catch(1);

const sortBySchema = z.preprocess(firstValue, z.enum(['date', 'rate'])).catch(DEFAULT_POST_SORT.by);

const directionSchema = z
  .preprocess(firstValue, z.enum(['asc', 'desc']))
  .catch(DEFAULT_POST_SORT.direction);

/** Account ids are UUIDs; anything else can never match an account. */
export const accountIdSchema = z.uuid();

function asRecord(input: unknown): Record<string, unknown> {
  return input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {};
}

/**
 * Accepts `"instagram,x"` or `["instagram", "x"]`. Unknown names are dropped; an empty result
 * means "all networks". The order follows PLATFORMS and duplicates are removed.
 */
export function parsePlatforms(value: unknown): Platform[] {
  const values = Array.isArray(value) ? value : [value];
  const names = values
    .filter((item): item is string => typeof item === 'string')
    .flatMap((item) => item.split(','))
    .map((item) => item.trim().toLowerCase());
  const known = new Set(names.filter((name) => platformSchema.safeParse(name).success));
  return PLATFORMS.filter((platform) => known.has(platform));
}

export type DashboardParams = { range: RangeDays; platforms: Platform[] };

/** Dashboard URL params; invalid values fall back to range 30 and all networks. */
export function parseDashboardParams(input: unknown): DashboardParams {
  const params = asRecord(input);
  return { range: rangeSchema.parse(params.range), platforms: parsePlatforms(params.platforms) };
}

/** Account detail URL params; an invalid range falls back to 30. */
export function parseAccountDetailParams(input: unknown): { range: RangeDays } {
  return { range: rangeSchema.parse(asRecord(input).range) };
}

export type PostsParams = {
  platforms: Platform[];
  accountId: string | null;
  sort: PostSort;
  page: number;
};

/**
 * Post list URL params (`platforms`, `accountId`, `sort=date|rate`, `dir=asc|desc`, `page`).
 * Defaults: all networks, all accounts, newest first, page 1.
 */
export function parsePostsParams(input: unknown): PostsParams {
  const params = asRecord(input);
  const accountId = accountIdSchema.safeParse(firstValue(params.accountId));
  return {
    platforms: parsePlatforms(params.platforms),
    accountId: accountId.success ? accountId.data : null,
    sort: { by: sortBySchema.parse(params.sort), direction: directionSchema.parse(params.dir) },
    page: pageSchema.parse(params.page),
  };
}

/** Input of the `syncAccountNow` action. */
export const syncAccountNowSchema = z.object({ accountId: accountIdSchema });
