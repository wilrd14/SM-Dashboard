import { describe, expect, it } from 'vitest';

import {
  formatChange,
  formatCompact,
  formatDay,
  formatExact,
  formatPercent,
  formatPeriod,
} from '@/modules/metrics/components/format';

// Intl puts non-breaking spaces before "%"; compare with plain spaces.
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

describe('formatCompact', () => {
  it.each([
    [980, '980'],
    [12_400, '12,4 k'],
    [12_000, '12 k'],
    [1_250_000, '1,3 M'],
    [-2_500, '-2,5 k'],
  ])('%d → %s', (value, expected) => {
    expect(plain(formatCompact(value))).toBe(expected);
  });
});

describe('formatExact', () => {
  it('groups thousands in es-ES', () => {
    expect(plain(formatExact(1_234_567))).toBe('1.234.567');
  });
});

describe('formatPercent', () => {
  it('shows a fraction as a percent with one decimal', () => {
    expect(plain(formatPercent(0.0423))).toBe('4,2 %');
  });
});

describe('formatChange', () => {
  it('marks increases as up with a plus sign', () => {
    expect(formatChange(0.123)).toEqual({ direction: 'up', text: '+12,3 %' });
  });

  it('marks decreases as down', () => {
    expect(formatChange(-0.05)).toEqual({ direction: 'down', text: '-5 %' });
  });

  it('marks no change as flat', () => {
    expect(formatChange(0)).toEqual({ direction: 'flat', text: '0 %' });
  });

  it.each([0.0004, -0.0004, 0.00001, -0.00001])('marks %d, shown as 0 %%, as flat', (change) => {
    expect(formatChange(change)).toEqual({ direction: 'flat', text: '0 %' });
  });

  it.each([
    [0.0006, 'up', '+0,1 %'],
    [-0.0006, 'down', '-0,1 %'],
    [0.0005, 'up', '+0,1 %'],
    [-0.0005, 'down', '-0,1 %'],
  ])('keeps the direction of %d, shown as 0,1 %%', (change, direction, text) => {
    expect(formatChange(change)).toEqual({ direction, text });
  });

  it('returns null when there is nothing to compare', () => {
    expect(formatChange(null)).toBeNull();
  });
});

describe('formatPeriod', () => {
  it('shows the year once when both ends share it', () => {
    expect(formatPeriod({ from: '2026-11-20', to: '2026-12-19' })).toBe('20 nov – 19 dic 2026');
  });

  it('shows both years across a new year', () => {
    expect(formatPeriod({ from: '2026-12-20', to: '2027-01-18' })).toBe(
      '20 dic 2026 – 18 ene 2027',
    );
  });
});

describe('formatDay', () => {
  it('shows day and short month', () => {
    expect(formatDay('2026-12-05')).toBe('5 dic');
  });
});
