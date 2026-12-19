import { describe, expect, it } from 'vitest';

import { identity } from '@/shared/lib/identity';

describe('identity', () => {
  it('returns the same value', () => {
    expect(identity('sm-dashboard')).toBe('sm-dashboard');
  });
});
