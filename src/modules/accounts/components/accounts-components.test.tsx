import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { SocialAccountView } from '@/modules/accounts/types';
import { es } from '@/shared/lib/i18n/es';
import { TooltipProvider } from '@/shared/ui/tooltip';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
}));

vi.mock('@/modules/accounts/actions', () => ({
  disconnectAccountAction: vi.fn(),
}));

vi.mock('@/modules/metrics/actions', () => ({
  syncAccountNow: vi.fn(),
}));

const { AccountCard } = await import('./account-card');
const { AccountsList } = await import('./accounts-list');
const { ConnectAccountDialog, ConnectPlatformList } = await import('./connect-account-dialog');
const { buildPlatformOptions } = await import('./format');
const { default: AccountsError } = await import('@/app/(app)/accounts/error');

const NOW = new Date('2026-12-20T12:00:00Z');

function makeAccount(overrides: Partial<SocialAccountView> = {}): SocialAccountView {
  return {
    id: 'acc-1',
    platform: 'instagram',
    externalId: 'ext-1',
    handle: 'marca_demo',
    displayName: 'Marca Demo',
    avatarUrl: null,
    profileUrl: 'https://example.com/marca_demo',
    status: 'active',
    lastSyncedAt: new Date(NOW.getTime() - 2 * 3_600_000),
    lastManualSyncAt: null,
    createdAt: new Date('2026-11-01T10:00:00Z'),
    ...overrides,
  };
}

function renderWithTooltip(node: React.ReactNode): string {
  return renderToStaticMarkup(<TooltipProvider>{node}</TooltipProvider>);
}

describe('AccountCard', () => {
  it('renders platform icon, name, handle, active badge, relative time and sync button', () => {
    const html = renderWithTooltip(
      <AccountCard account={makeAccount()} timeZone="UTC" nowIso={NOW.toISOString()} />,
    );

    expect(html).toContain('aria-label="Instagram"');
    expect(html).toContain('Marca Demo');
    expect(html).toContain('@marca_demo');
    expect(html).toContain('data-status="active"');
    expect(html).toContain(es.status.active);
    expect(html).toMatch(/2\s*h/i);
    expect(html).toContain('href="/accounts/acc-1"');
    expect(html).toContain(es.accounts.card.syncNow);
    expect(html).not.toContain('disabled=""');
    expect(html).toContain('MD');
  });

  it('wraps long account names instead of truncating them', () => {
    const displayName = 'Fundación Internacional de Comunicación y Cultura';
    const html = renderWithTooltip(
      <AccountCard
        account={makeAccount({ displayName })}
        timeZone="UTC"
        nowIso={NOW.toISOString()}
      />,
    );
    const link = html.match(/<a [^>]*href="\/accounts\/acc-1"[^>]*>[^<]*<\/a>/)?.[0];
    expect(link).toContain(displayName);
    expect(link).toContain('break-words');
    expect(link).not.toContain('truncate');
  });

  it('wraps long handles instead of truncating them', () => {
    const handle = 'usuario_con_un_nombre_larguisimo_que_no_cabe_en_la_tarjeta';
    const html = renderWithTooltip(
      <AccountCard account={makeAccount({ handle })} timeZone="UTC" nowIso={NOW.toISOString()} />,
    );
    const span = html.match(new RegExp(`<span[^>]*>@${handle}</span>`))?.[0];
    expect(span).toContain('break-words');
    expect(span).not.toContain('truncate');
  });

  it('shows warning badge and Reconnect link for needs_reauth accounts', () => {
    const html = renderWithTooltip(
      <AccountCard
        account={makeAccount({
          id: 'acc-reauth',
          platform: 'linkedin',
          status: 'needs_reauth',
        })}
        timeZone="UTC"
        nowIso={NOW.toISOString()}
      />,
    );

    expect(html).toContain('data-status="needs_reconnect"');
    expect(html).toContain(es.status.needs_reconnect);
    expect(html).toContain(es.accounts.card.reconnect);
    expect(html).toContain('href="/api/connect/linkedin?accountId=acc-reauth"');
  });

  it('shows error badge and never synced copy when lastSyncedAt is null', () => {
    const html = renderWithTooltip(
      <AccountCard
        account={makeAccount({ status: 'error', lastSyncedAt: null })}
        timeZone="UTC"
        nowIso={NOW.toISOString()}
      />,
    );

    expect(html).toContain('data-status="error"');
    expect(html).toContain(es.accounts.card.neverSynced);
  });

  it('disables Sync now during the 5-minute manual sync cooldown', () => {
    const html = renderWithTooltip(
      <AccountCard
        account={makeAccount({
          lastManualSyncAt: new Date(NOW.getTime() - 2 * 60_000),
        })}
        timeZone="UTC"
        nowIso={NOW.toISOString()}
      />,
    );

    expect(html).toContain(es.accounts.card.syncNow);
    expect(html).toContain('disabled=""');
    expect(html).toContain(es.accounts.card.syncCooldown(3));
  });

  it('renders an img element when avatarUrl is present', () => {
    const html = renderWithTooltip(
      <AccountCard
        account={makeAccount({ avatarUrl: 'https://example.com/avatar.png' })}
        timeZone="UTC"
        nowIso={NOW.toISOString()}
      />,
    );

    expect(html).toContain('<img');
    expect(html).toContain('alt="Marca Demo"');
    expect(html).toContain('src="https://example.com/avatar.png"');
  });
});

describe('ConnectPlatformList', () => {
  it('disables unconfigured networks and omits mock when not registered', () => {
    const html = renderToStaticMarkup(<ConnectPlatformList platforms={buildPlatformOptions([])} />);

    expect(html).toContain(es.platforms.instagram);
    expect(html).toContain(es.platforms.youtube);
    expect(html).toContain(es.accounts.connectDialog.notConfigured);
    expect(html).not.toContain(es.platforms.mock);
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain('href="/api/connect/');
  });

  it('links configured platforms including mock to the OAuth start route', () => {
    const html = renderToStaticMarkup(
      <ConnectPlatformList
        platforms={buildPlatformOptions([{ platform: 'mock', configured: true }])}
      />,
    );

    expect(html).toContain(es.platforms.mock);
    expect(html).toContain('href="/api/connect/mock"');
    expect(html).toContain(es.accounts.connectDialog.connectAction);
    expect(html).toContain(es.accounts.connectDialog.notConfigured);
  });
});

describe('ConnectAccountDialog', () => {
  it('renders the trigger button with the requested label', () => {
    const html = renderToStaticMarkup(
      <ConnectAccountDialog platforms={buildPlatformOptions([])} triggerLabel="Conectar cuenta" />,
    );

    expect(html).toContain('Conectar cuenta');
  });
});

describe('AccountsList', () => {
  it('renders the Brief §7 EmptyState when there are no accounts', () => {
    const html = renderWithTooltip(
      <AccountsList
        accounts={[]}
        platforms={buildPlatformOptions([])}
        timeZone="UTC"
        nowIso={NOW.toISOString()}
      />,
    );

    expect(html).toContain(es.accounts.empty.description);
    expect(html).toContain(es.accounts.empty.cta);
  });

  it('renders a card for each of the 10 seeded accounts', () => {
    const accounts = Array.from({ length: 10 }, (_, index) =>
      makeAccount({
        id: `acc-${index + 1}`,
        displayName: `Cuenta demo ${index + 1}`,
        handle: `demo_${index + 1}`,
        status: index === 9 ? 'needs_reauth' : 'active',
      }),
    );

    const html = renderWithTooltip(
      <AccountsList
        accounts={accounts}
        platforms={buildPlatformOptions([])}
        timeZone="UTC"
        nowIso={NOW.toISOString()}
      />,
    );

    for (let index = 1; index <= 10; index += 1) {
      expect(html).toContain(`Cuenta demo ${index}`);
    }
    expect(html).toContain(es.status.needs_reconnect);
  });
});

describe('AccountsError', () => {
  it('renders friendly copy and retry button', () => {
    const html = renderToStaticMarkup(<AccountsError error={new Error('boom')} reset={vi.fn()} />);

    expect(html).toContain(es.accounts.error.title);
    expect(html).toContain(es.accounts.error.description);
    expect(html).toContain(es.actions.retry);
  });
});
