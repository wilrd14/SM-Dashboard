import { z } from 'zod';

import { logger } from '@/shared/lib/logger';

import { providerFetch } from '../http';
import { ProviderError } from '../types';

/**
 * LinkedIn requires this header on every versioned call and does not fall back to the latest one:
 * https://learn.microsoft.com/en-us/linkedin/marketing/versioning
 * Version 202611 (November 2026) is the latest and is sunset on November 16, 2027:
 * https://learn.microsoft.com/en-us/linkedin/marketing/integrations/migrations
 */
export const LINKEDIN_VERSION = '202611';

export const REST_API = 'https://api.linkedin.com/rest';

const DAY_MS = 86_400_000;

/** Start of a UTC day, in milliseconds since the epoch. */
export function dayStart(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

export function addDays(time: number, days: number): number {
  return time + days * DAY_MS;
}

export function utcDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

export function organizationUrn(externalId: string): string {
  if (!/^\d+$/.test(externalId)) {
    throw new ProviderError('permanent', 'Invalid LinkedIn organization id');
  }
  return `urn:li:organization:${externalId}`;
}

/** Restli 2.0 time interval, as used by the statistics finders. */
export function dailyIntervals(start: number, end: number): string {
  return `(timeRange:(start:${start},end:${end}),timeGranularityType:DAY)`;
}

// 403 also covers an app without access to the API product, which reconnecting does not fix:
// https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/error-handling
function translateApiError(error: unknown): unknown {
  if (error instanceof ProviderError && error.status === 403) {
    return new ProviderError('permanent', error.message, {
      status: error.status,
      retryAfterSeconds: error.retryAfterSeconds,
    });
  }
  return error;
}

/** Validates a JSON answer. The errors carry no cause because it could quote the body. */
export async function parseJson<Schema extends z.ZodType>(
  response: Response,
  schema: Schema,
): Promise<z.output<Schema>> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ProviderError('temporary', 'Unexpected response from LinkedIn');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ProviderError('permanent', 'Unexpected response from LinkedIn');
  }
  return parsed.data;
}

/**
 * Authorized GET to the versioned API. The query is written as given because Restli uses
 * `(`, `)` and `,` inside its values, which LinkedIn's samples send unencoded.
 */
export async function apiGet<Schema extends z.ZodType>(
  path: string,
  query: string,
  accessToken: string,
  schema: Schema,
): Promise<z.output<Schema>> {
  let response: Response;
  try {
    response = await providerFetch(`${REST_API}${path}${query ? `?${query}` : ''}`, {
      headers: {
        authorization: `Bearer ${accessToken}`,
        'linkedin-version': LINKEDIN_VERSION,
        'x-restli-protocol-version': '2.0.0',
      },
    });
  } catch (error) {
    throw translateApiError(error);
  }
  return parseJson(response, schema);
}

/** Awaits data the sync can go without: a permanent failure gives undefined, any other is thrown. */
export async function optionalData<T>(request: Promise<T>): Promise<T | undefined> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ProviderError && error.kind === 'permanent') {
      logger.warn('LinkedIn data left out', { reason: error.message });
      return undefined;
    }
    throw error;
  }
}

export const pagingSchema = z
  .object({
    links: z.array(z.object({ rel: z.string().optional() })).optional(),
  })
  .optional();

export function hasNextPage(paging: z.output<typeof pagingSchema>): boolean {
  return paging?.links?.some((link) => link.rel === 'next') ?? false;
}

export const encoded = (value: string): string => encodeURIComponent(value);
