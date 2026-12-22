import { describe, expect, it, vi } from 'vitest';

import { errorReason, logger } from '@/shared/lib/logger';

describe('logger', () => {
  it('redacts sensitive keys and nested values', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    logger.info('connected', {
      userId: 'u1',
      accessToken: 'secret-token',
      nested: { password: 'pw', cookie: 'sid', Authorization: 'Bearer abc', keep: 'ok' },
      list: [{ refresh_token: 'r' }],
    });
    const line = String(write.mock.calls[0]?.[0]);
    write.mockRestore();
    expect(line).toContain('"userId":"u1"');
    expect(line).toContain('"keep":"ok"');
    expect(line).not.toContain('secret-token');
    expect(line).not.toContain('pw');
    expect(line).not.toContain('sid');
    expect(line).not.toContain('Bearer abc');
    expect(line).not.toContain('"r"');
    expect(line).toContain('[REDACTED]');
  });

  it('drops the parameters of a failed query from any string', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    logger.error('failed', {
      reason: 'Failed query: insert into "post" values ($1)\nparams: my caption\nsecond line',
    });
    const line = String(write.mock.calls[0]?.[0]);
    write.mockRestore();
    expect(line).toContain('insert into');
    expect(line).not.toContain('my caption');
    expect(line).not.toContain('second line');
  });

  it('writes each level as JSON', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    logger.error('e');
    logger.warn('w');
    logger.debug('d');
    const lines = write.mock.calls.map((call) => String(call[0]));
    write.mockRestore();
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('"level":"error"');
    expect(lines[2]).toContain('"level":"debug"');
  });
});

describe('errorReason', () => {
  it('names the root cause and its code, never the message', () => {
    const cause = Object.assign(new Error('bad value: my caption'), {
      name: 'PostgresError',
      code: '22021',
    });
    expect(errorReason(new Error('params: my caption', { cause }))).toBe('PostgresError 22021');
    expect(errorReason(new TypeError('my caption'))).toBe('TypeError');
    expect(errorReason('my caption')).toBe('Unknown error');
  });
});
