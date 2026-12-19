import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { PlatformIcon } from '@/shared/ui/platform-icon';

describe('PlatformIcon', () => {
  it.each([
    ['instagram', 'Instagram'],
    ['facebook', 'Facebook'],
    ['x', 'X'],
    ['linkedin', 'LinkedIn'],
    ['tiktok', 'TikTok'],
    ['youtube', 'YouTube'],
    ['mock', 'Demo (mock)'],
  ] as const)('exposes an aria-label for %s', (platform, label) => {
    const html = renderToStaticMarkup(<PlatformIcon platform={platform} />);

    expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain('<svg');
  });
});
