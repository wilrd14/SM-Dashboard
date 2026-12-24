import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { SyncStatus, summarizeSync } from '@/shared/ui/sync-status/sync-status';
import { TooltipProvider } from '@/shared/ui/tooltip';

const NOW = new Date('2026-12-20T12:00:00Z');
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

describe('summarizeSync', () => {
  it('is ok when every account is active', () => {
    const summary = summarizeSync([
      { label: 'Instagram · @a', status: 'active', lastSyncedAt: minutesAgo(30) },
      { label: 'X · @b', status: 'active', lastSyncedAt: minutesAgo(12) },
    ]);
    expect(summary).toEqual({
      tone: 'ok',
      upToDate: 2,
      total: 2,
      lastSyncedAt: minutesAgo(12),
      affected: [],
    });
  });

  it('warns and lists accounts that need reconnecting or failed', () => {
    const summary = summarizeSync([
      { label: 'Instagram · @a', status: 'needs_reauth', lastSyncedAt: null },
      { label: 'X · @b', status: 'error', lastSyncedAt: minutesAgo(5) },
      { label: 'TikTok · @c', status: 'active', lastSyncedAt: null },
    ]);
    expect(summary.tone).toBe('warning');
    expect(summary.upToDate).toBe(1);
    expect(summary.affected).toEqual(['Instagram · @a', 'X · @b']);
  });
});

describe('SyncStatus', () => {
  it('renders nothing without accounts', () => {
    expect(renderToStaticMarkup(<SyncStatus accounts={[]} now={NOW} />)).toBe('');
  });

  it('shows the last sync and how many accounts are up to date', () => {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <SyncStatus
          now={NOW}
          accounts={[
            { label: 'Instagram · @a', status: 'active', lastSyncedAt: minutesAgo(12) },
            { label: 'X · @b', status: 'needs_reauth', lastSyncedAt: minutesAgo(40) },
          ]}
        />
      </TooltipProvider>,
    );
    expect(html).toContain('Sincronizado');
    expect(html).toContain('hace 12 min');
    expect(html).toContain('1 de 2 al día');
    expect(html).toContain('data-tone="warning"');
  });
});
