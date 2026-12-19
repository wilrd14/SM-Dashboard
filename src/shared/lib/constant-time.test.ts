import { describe, expect, it } from 'vitest';

import { constantTimeEqual } from '@/shared/lib/constant-time';

describe('constantTimeEqual', () => {
  it('accepts equal secrets and rejects different ones', () => {
    expect(constantTimeEqual('cron-secret', 'cron-secret')).toBe(true);
    expect(constantTimeEqual('cron-secret', 'other')).toBe(false);
    expect(constantTimeEqual('short', 'a-much-longer-secret')).toBe(false);
  });
});
