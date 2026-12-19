import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { StatusBadge } from '@/shared/ui/status-badge';

describe('StatusBadge', () => {
  it.each([
    ['active', 'Activa'],
    ['syncing', 'Sincronizando…'],
    ['needs_reconnect', 'Requiere reconexión'],
    ['error', 'Error'],
  ] as const)('renders text and an icon for %s', (status, label) => {
    const html = renderToStaticMarkup(<StatusBadge status={status} />);

    expect(html).toContain(label);
    expect(html).toContain('<svg');
    expect(html).toContain(`data-status="${status}"`);
  });
});
