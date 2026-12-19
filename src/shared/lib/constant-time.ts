import { createHash, timingSafeEqual } from 'node:crypto';

/** Compares two secrets in constant time, including when their lengths differ. */
export function constantTimeEqual(left: string, right: string): boolean {
  const leftHash = createHash('sha256').update(left).digest();
  const rightHash = createHash('sha256').update(right).digest();
  return timingSafeEqual(leftHash, rightHash);
}
