import { describe, expect, it } from 'vitest';

import { Toaster } from '@/shared/ui/toast';

describe('Toaster', () => {
  it('forces the color tokens over the unlayered styles of sonner', () => {
    const classes = Toaster().props.toastOptions.className.split(' ');
    expect(classes).toEqual(
      expect.arrayContaining(['border-border!', 'bg-surface!', 'text-text!']),
    );
  });
});
