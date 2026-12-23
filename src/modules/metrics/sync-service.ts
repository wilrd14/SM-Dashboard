import { getValidTokens, markNeedsReauth, providerErrorCode } from '@/modules/accounts/service';
import { notify } from '@/modules/notifications/service';
import { getProvider, listProviders } from '@/modules/providers/registry';
import { ProviderError, type ExternalPostData, type TokenSet } from '@/modules/providers/types';
import { appError, type ErrorCode } from '@/shared/lib/errors';
import { es } from '@/shared/lib/i18n/es';
import { errorReason, logger } from '@/shared/lib/logger';
import { err, ok, type Result } from '@/shared/lib/result';

import { getLastDaysRange } from './repository';
import { ESTIMATED_IMPRESSIONS } from './schemas';
import { markSynced, upsertDailyMetrics, upsertPostsWithSnapshots } from './sync-data-repository';
import {
  claimManualSync,
  closeStaleSyncRuns,
  findSyncTarget,
  finishSyncRun,
  isRunOpen,
  listAccountsDueForSync,
  releaseManualSync,
  startSyncRun,
  type OpenRun,
  type SyncTarget,
  type SyncTrigger,
} from './write-repository';

const DAY_MS = 86_400_000;
/** Accounts synced less than 6 h ago are skipped by the cron (RF-04); a network can ask for more. */
export const CRON_INTERVAL_MS = 6 * 3_600_000;
/** At most 25 accounts per cron run, so a run fits in the function time limit. */
export const CRON_BATCH_SIZE = 25;
/** "Sincronizar ahora" can run once every 5 minutes per account. */
export const MANUAL_SYNC_INTERVAL_MS = 5 * 60_000;

/** Days fetched on the first sync, and the most on any other. */
const MAX_DAYS = 90;
/** Least days of metrics, and those read again before the last sync: networks report days late. */
const METRIC_DAYS = 7;
const POST_DAYS = 30;

// Reaches back to the last successful sync, so a long pause leaves no gap.
function daysToFetch(minimum: number, { lastSyncedAt }: SyncTarget, now: Date): number {
  if (!lastSyncedAt) return MAX_DAYS;
  const paused = Math.floor((now.getTime() - lastSyncedAt.getTime()) / DAY_MS);
  return Math.min(MAX_DAYS, Math.max(minimum, paused + METRIC_DAYS));
}

/** Engagements stored with a snapshot: likes + comments + shares + saves; null if none reported. */
export function postEngagements(metrics: ExternalPostData['metrics']): number | null {
  const parts = [metrics.likes, metrics.comments, metrics.shares, metrics.saves].filter(
    (value): value is number => value !== undefined,
  );
  return parts.length === 0 ? null : parts.reduce((sum, value) => sum + value, 0);
}

// Last value wins: one upsert statement cannot touch the same key twice.
function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  return [...new Map(items.map((item) => [key(item), item])).values()];
}

class SyncFailure extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

async function requireTokens(target: SyncTarget, now: Date): Promise<TokenSet> {
  const tokens = await getValidTokens(target.id, now);
  if (!tokens.ok) {
    throw new SyncFailure(tokens.error.code, tokens.error.message);
  }
  return tokens.data;
}

async function fetchAndStore(
  target: SyncTarget,
  run: OpenRun,
  tokens: TokenSet,
  now: Date,
): Promise<void> {
  const provider = getProvider(target.platform);
  if (!provider) {
    throw new SyncFailure('PROVIDER_PERMANENT', 'Platform is not configured');
  }
  const metricDays = daysToFetch(METRIC_DAYS, target, now);
  const { from, to } = await getLastDaysRange(target.userId, metricDays, now);
  const utcToday = now.toISOString().slice(0, 10);
  const daily = await provider.fetchDailyMetrics(
    tokens,
    target.externalId,
    from,
    // East of UTC the user's day starts earlier, and Meta would get a range that is in the future.
    to < utcToday ? to : utcToday,
  );
  await upsertDailyMetrics(
    target.id,
    run.runId,
    uniqueBy(daily, (row) => row.date),
  );

  const posts = await provider.fetchRecentPosts(
    tokens,
    target.externalId,
    new Date(now.getTime() - daysToFetch(POST_DAYS, target, now) * DAY_MS),
  );
  await upsertPostsWithSnapshots(
    target.id,
    run,
    uniqueBy(posts, (post) => post.externalId).map((post) => ({
      ...post,
      engagements: postEngagements(post.metrics),
    })),
    now,
    ESTIMATED_IMPRESSIONS.includes(target.platform),
  );
  await markSynced(target.id, run.runId, now);
}

function failureOf(error: unknown): SyncFailure {
  if (error instanceof SyncFailure) {
    return error;
  }
  if (error instanceof ProviderError) {
    return new SyncFailure(providerErrorCode(error), error.message);
  }
  return new SyncFailure('INTERNAL', errorReason(error));
}

async function reportFailure(
  target: SyncTarget,
  failure: SyncFailure,
  tokens: TokenSet | undefined,
): Promise<void> {
  if (failure.code === 'PROVIDER_AUTH') {
    // Creates the `account_needs_reauth` notification once per transition. Without tokens it was
    // their renewal that failed, and `getValidTokens` has already marked the account.
    if (tokens) {
      await markNeedsReauth(target.id, failure.message, tokens.accessToken);
    }
    return;
  }
  await notify(
    target.userId,
    'sync_failed',
    es.notifications.syncFailed(target.handle, es.platforms[target.platform]),
    `/accounts/${target.id}`,
  );
}

// Each step must happen even if the other one fails.
async function recordFailure(
  target: SyncTarget,
  runId: string,
  failure: SyncFailure,
  tokens: TokenSet | undefined,
): Promise<void> {
  try {
    await reportFailure(target, failure, tokens);
  } finally {
    await finishSyncRun(runId, {
      status: 'error',
      errorCode: failure.code,
      errorMessage: failure.message,
    });
  }
}

/**
 * Syncs one account (SYSTEM-ARCHITECTURE.md §9): opens a `sync_run`, upserts daily metrics
 * and recent posts with a snapshot, and closes the run. A failure leaves the run in `error`,
 * notifies the owner and, on an auth error, moves the account to `needs_reauth`. When another
 * run already covers this request nothing is synced: it returns that run with `skipped`. So does
 * a run that was closed meanwhile, for example replaced by a reconnection: it stops writing.
 */
export async function syncAccount(
  accountId: string,
  trigger: SyncTrigger,
  now: Date = new Date(),
): Promise<Result<{ runId: string; skipped?: true }>> {
  const target = await findSyncTarget(accountId);
  if (!target) {
    return err(appError('NOT_FOUND', 'Account not found'));
  }
  const { opened, ...run } = await startSyncRun(accountId, trigger, now);
  const { runId } = run;
  const startedAt = Date.now();
  const fields = { runId, accountId, userId: target.userId, platform: target.platform, trigger };
  if (!opened) {
    logger.info('Sync skipped, another run covers it', fields);
    return ok({ runId, skipped: true });
  }
  let tokens: TokenSet | undefined;
  try {
    tokens = await requireTokens(target, now);
    await fetchAndStore(target, run, tokens, now);
    await finishSyncRun(runId, { status: 'success' });
    logger.info('Sync run finished', {
      ...fields,
      durationMs: Date.now() - startedAt,
      result: 'success',
    });
    return ok({ runId });
  } catch (error) {
    if (!(await isRunOpen(runId))) {
      logger.info('Sync run stopped, it was already closed', fields);
      return ok({ runId, skipped: true });
    }
    const failure = failureOf(error);
    logger.error('Sync run finished', {
      ...fields,
      durationMs: Date.now() - startedAt,
      result: 'error',
      errorCode: failure.code,
      reason: failure.message,
    });
    await recordFailure(target, runId, failure, tokens);
    return err(appError(failure.code, 'Sync failed'));
  }
}

export type ScheduledSyncSummary = {
  processed: number;
  succeeded: number;
  /** Accounts covered by another run; they are not failures and notify nobody. */
  skipped: number;
  failed: number;
};

/**
 * Cron entry point: syncs up to 25 active accounts not synced in the last 6 hours, or in the
 * longer interval their network declares. Each account runs on its own, so one failure never stops
 * the others. Also closes the runs that an earlier process left open.
 */
export async function runScheduledSync(now: Date = new Date()): Promise<ScheduledSyncSummary> {
  const startedAt = Date.now();
  const staleRuns = await closeStaleSyncRuns();
  const accountIds = await listAccountsDueForSync(
    new Date(now.getTime() - CRON_INTERVAL_MS),
    CRON_BATCH_SIZE,
    listProviders().flatMap(({ platform, minSyncIntervalMs }) =>
      minSyncIntervalMs ? [{ platform, before: new Date(now.getTime() - minSyncIntervalMs) }] : [],
    ),
  );
  logger.info('Scheduled sync started', { accounts: accountIds.length, staleRuns });
  const summary: ScheduledSyncSummary = { processed: 0, succeeded: 0, skipped: 0, failed: 0 };
  for (const accountId of accountIds) {
    summary.processed += 1;
    try {
      const result = await syncAccount(accountId, 'cron', now);
      if (!result.ok) {
        summary.failed += 1;
      } else {
        summary[result.data.skipped ? 'skipped' : 'succeeded'] += 1;
      }
    } catch (error) {
      summary.failed += 1;
      logger.error('Scheduled sync of an account crashed', {
        accountId,
        reason: errorReason(error),
      });
    }
  }
  logger.info('Scheduled sync finished', { ...summary, durationMs: Date.now() - startedAt });
  return summary;
}

/**
 * "Sincronizar ahora": syncs one of the user's accounts at most once every 5 minutes.
 * Another user's account is `NOT_FOUND`; a second request within 5 minutes, or one
 * while the account is already syncing, is `RATE_LIMITED`. The latter does not use up the turn.
 */
export async function requestManualSync(
  userId: string,
  accountId: string,
  now: Date = new Date(),
): Promise<Result<{ runId: string }>> {
  const claim = await claimManualSync(
    userId,
    accountId,
    now,
    new Date(now.getTime() - MANUAL_SYNC_INTERVAL_MS),
  );
  if (claim === 'not_found') {
    return err(appError('NOT_FOUND', 'Account not found'));
  }
  if (claim === 'rate_limited') {
    return err(appError('RATE_LIMITED', 'Manual sync allowed once every 5 minutes'));
  }
  const result = await syncAccount(accountId, 'manual', now);
  if (result.ok && result.data.skipped) {
    await releaseManualSync(accountId, now);
    return err(appError('RATE_LIMITED', 'The account is already syncing'));
  }
  return result;
}
