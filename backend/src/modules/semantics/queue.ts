import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { parseStoredSettings } from '../profile/profile.schemas.js';

// Change the token in the SAME transaction as the edit. An older worker may finish
// aggregation, but can no longer publish after exclusion or withdrawal.
export async function invalidateDiet(tx: Prisma.TransactionClient, userId: string) {
  await tx.dietSnapshot.deleteMany({ where: { userId } });
  await tx.semanticJob.deleteMany({ where: { key: `user:${userId}` } });
}
export async function scheduleDiet(tx: Prisma.TransactionClient, userId: string, now: Date, immediate = false) {
  const settings = await tx.userSetting.findUnique({ where: { userId } });
  if (!settings) return;
  const { consents } = parseStoredSettings(settings);
  if (!consents.history) return;
  const key = `user:${userId}`;
  const snapshot = await tx.dietSnapshot.findUnique({ where: { userId }, select: { updatedAt: true } });
  const count = immediate ? 3 : await tx.record.count({ where: { userId, kind: { in: ['SELECTED', 'PREVIOUSLY_ORDERED'] },
    deletedAt: null, useForRecommendation: true, createdAt: { gt: snapshot?.updatedAt ?? new Date(0) }, occurredAt: { lte: now } } });
  const pending = await tx.semanticJob.findUnique({ where: { key } });
  const daily = now.getTime() + 86400000 - now.getTime() % 86400000;
  const nextRunAt = count >= 3 ? now : new Date(Math.min(daily, pending?.nextRunAt.getTime() ?? daily));
  const data = { fingerprint: randomUUID(), nextRunAt, lease: null, attempts: 0, failure: null };
  await tx.semanticJob.upsert({ where: { key }, create: { key, ...data }, update: data });
}
