import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Dialog, DialogOverlay } from '@/shared/ui/dialog';

describe('DialogOverlay', () => {
  it('takes its color from the overlay token', () => {
    const html = renderToStaticMarkup(
      <Dialog open>
        <DialogOverlay />
      </Dialog>,
    );
    expect(html).toMatch(/class="[^"]*\bbg-\(--color-overlay\)/);
  });
});
