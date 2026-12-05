import { HttpException } from '@nestjs/common';
import { tokenDigest } from './account-email.service';

const counters = new Map<string, { count: number; expiresAt: number }>();

export function limitAccount(
  purpose: string,
  identifier: string,
  limit: number,
  windowMs: number,
) {
  const now = Date.now();
  const key = purpose + ':' + tokenDigest(identifier.trim().toLowerCase());
  const current = counters.get(key);
  if (current && current.expiresAt > now) {
    if (current.count >= limit)
      throw new HttpException('Too many attempts. Try again later.', 429);
    current.count++;
    return;
  }
  if (counters.size >= 10_000) {
    for (const [id, value] of counters)
      if (value.expiresAt <= now) counters.delete(id);
    if (counters.size >= 10_000)
      throw new HttpException('Too many attempts. Try again later.', 429);
  }
  counters.set(key, { count: 1, expiresAt: now + windowMs });
}
