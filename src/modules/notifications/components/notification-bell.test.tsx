import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import {
  NotificationBell,
  NotificationList,
  type NotificationView,
} from '@/modules/notifications/components/notification-bell';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock('@/modules/notifications/actions', () => ({ markAllReadAction: vi.fn() }));

const NOW = new Date('2026-12-20T12:00:00Z');

const items: NotificationView[] = [
  {
    id: 'n1',
    type: 'account_needs_reauth',
    message: 'La cuenta @marca de Instagram requiere reconexión.',
    link: '/accounts/a1',
    createdAt: new Date('2026-12-20T10:00:00Z'),
    read: false,
  },
  {
    id: 'n2',
    type: 'sync_failed',
    message: 'Falló la sincronización de @marca.',
    link: '/accounts/a2',
    createdAt: new Date('2026-12-19T12:00:00Z'),
    read: true,
  },
];

describe('NotificationBell', () => {
  it('shows the unread count on the bell and in its label', () => {
    const html = renderToStaticMarkup(
      <NotificationBell notifications={items} unread={3} now={NOW} />,
    );
    expect(html).toContain('aria-label="Notificaciones, 3 sin leer"');
    expect(html).toContain('>3</span>');
  });

  it('caps the badge at 9+', () => {
    const html = renderToStaticMarkup(
      <NotificationBell notifications={items} unread={12} now={NOW} />,
    );
    expect(html).toContain('>9+</span>');
  });

  it('hides the badge when everything is read', () => {
    const html = renderToStaticMarkup(
      <NotificationBell notifications={items} unread={0} now={NOW} />,
    );
    expect(html).toContain('aria-label="Notificaciones"');
    expect(html).not.toContain('data-slot="unread-count"');
  });
});

describe('NotificationList', () => {
  it('links each notification and marks the unread ones with text', () => {
    const html = renderToStaticMarkup(
      <NotificationList notifications={items} now={NOW} onNavigate={() => {}} />,
    );
    expect(html).toContain('href="/accounts/a1"');
    expect(html).toContain('href="/accounts/a2"');
    expect(html.match(/Sin leer/g)).toHaveLength(1);
    expect(html).toContain('Requiere reconexión');
    expect(html).toContain('Sincronización fallida');
    expect(html).toContain('hace 2 h');
  });

  it('shows an empty state without notifications', () => {
    const html = renderToStaticMarkup(
      <NotificationList notifications={[]} now={NOW} onNavigate={() => {}} />,
    );
    expect(html).toContain('No tienes notificaciones');
  });
});
