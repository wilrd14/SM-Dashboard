import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const TOKENS = [
  '--color-bg',
  '--color-surface',
  '--color-surface-2',
  '--color-border',
  '--color-text',
  '--color-text-muted',
  '--color-primary',
  '--color-primary-fg',
  '--color-success',
  '--color-warning',
  '--color-danger',
  '--color-focus',
  '--color-chart-muted',
  '--color-overlay',
  '--platform-instagram',
  '--platform-facebook',
  '--platform-x',
  '--platform-linkedin',
  '--platform-tiktok',
  '--platform-youtube',
  '--platform-mock',
] as const;

describe('tokens.css', () => {
  const css = readFileSync(path.resolve(import.meta.dirname, 'tokens.css'), 'utf8');
  const light = css.slice(css.indexOf(':root'), css.indexOf('.dark'));
  const dark = css.slice(css.indexOf('.dark'));

  it.each(TOKENS)('defines %s in light and dark themes', (token) => {
    expect(light).toContain(`${token}:`);
    expect(dark).toContain(`${token}:`);
  });

  it('turns every animation off with reduced motion', () => {
    const reduced = css.slice(css.indexOf('(prefers-reduced-motion: reduce)'));
    const animations = [...css.matchAll(/(--animate-[\w-]+): (?!none)/g)].map((match) => match[1]);
    expect(animations.length).toBeGreaterThan(0);
    for (const name of animations) expect(reduced).toContain(`${name}: none;`);
  });

  it('darkens the page behind dialogs in both themes', () => {
    expect(light).toMatch(/--color-overlay: rgb\(0 0 0 \//);
    expect(dark).toMatch(/--color-overlay: rgb\(0 0 0 \//);
  });
});
