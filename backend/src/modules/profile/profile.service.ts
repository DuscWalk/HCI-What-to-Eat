import { invalidateDiet, scheduleDiet } from '../semantics/queue.js';
import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { issueSession, resolveSession } from '../../common/auth.js';
import { AppError } from '../../common/errors.js';
import { runSqliteWriteTransaction } from '../../common/sqliteLock.js';
import { DEFAULT_USER_SETTINGS, parseStoredSettings, serializeSettings } from './profile.schemas.js';
import type { SettingsDTO, SettingsPatchInput } from './profile.schemas.js';

export type TrustedProfileContext = Pick<SettingsDTO, 'consents' | 'settings'> & {
  userId: string;
  authorizedPreferences: SettingsDTO['preferences'];
};

export type CandidateLimitChange = { userId: string; previousLimit: number; nextLimit: number; now: Date };

// This callback can be replayed: use tx for database effects and keep external effects out.
export type BeforeCandidateLimitChange = (tx: Prisma.TransactionClient, change: CandidateLimitChange) => void | Promise<void>;

export type PatchUserSettingsOptions = {
  now: Date;
  onBeforeCandidateLimitChange?: BeforeCandidateLimitChange;
  txOptions?: Parameters<typeof runSqliteWriteTransaction>[2];
};

export type SessionResult = { token: string; expiresAt: Date; created: boolean };

export async function createOrReuseSession(
  prisma: PrismaClient,
  { existingToken, now }: { existingToken?: string; now: Date },
): Promise<SessionResult> {
  if (existingToken) {
    const session = await resolveSession(prisma, existingToken, now);
    if (session) return { token: existingToken, expiresAt: session.expiresAt, created: false };
  }

  const userId = randomUUID();
  const session = await runSqliteWriteTransaction(prisma, async (tx) => {
    await tx.user.create({ data: { id: userId, createdAt: now } });
    await tx.userSetting.create({ data: { userId, ...serializeSettings(DEFAULT_USER_SETTINGS), updatedAt: now } });
    return issueSession(tx, userId, now);
  });
  return { ...session, created: true };
}

export async function getUserSettings(prisma: Prisma.TransactionClient, userId: string): Promise<SettingsDTO> {
  const row = await prisma.userSetting.findUnique({ where: { userId } });
  if (!row) throw new AppError('NOT_FOUND');
  return parseStoredSettings(row);
}

export async function getTrustedProfileContext(
  prisma: Prisma.TransactionClient,
  userId: string,
): Promise<TrustedProfileContext> {
  const { preferences, consents, settings } = await getUserSettings(prisma, userId);
  return {
    userId,
    consents,
    settings,
    authorizedPreferences: consents.taste ? preferences : { tasteWeights: {} },
  };
}

function mergeLeaves<T extends object>(current: T, patch: Partial<T> | undefined): T {
  const supplied = Object.entries(patch ?? {}).filter(([, value]) => value !== undefined);
  return { ...current, ...Object.fromEntries(supplied) };
}

export async function patchUserSettings(
  prisma: PrismaClient,
  userId: string,
  patch: SettingsPatchInput,
  { now, onBeforeCandidateLimitChange, txOptions }: PatchUserSettingsOptions,
): Promise<SettingsDTO> {
  return runSqliteWriteTransaction(prisma, async (tx) => {
    const current = await getUserSettings(tx, userId);
    const merged: SettingsDTO = {
      preferences: mergeLeaves(current.preferences, patch.preferences),
      consents: mergeLeaves(current.consents, patch.consents),
      settings: mergeLeaves(current.settings, patch.settings),
    };

    const previousLimit = current.settings.candidateLimit;
    const nextLimit = merged.settings.candidateLimit;
    if (previousLimit !== nextLimit && onBeforeCandidateLimitChange) {
      await onBeforeCandidateLimitChange(tx, { userId, previousLimit, nextLimit, now });
    }

    await tx.userSetting.update({ where: { userId }, data: { ...serializeSettings(merged), updatedAt: now } });
    // Manual edits only affect live scoring; they must not discard history suggestions.
    if (current.consents.history !== merged.consents.history) {
      await invalidateDiet(tx, userId);
      if (merged.consents.history) await scheduleDiet(tx, userId, now, true);
    }
    return merged;
  }, txOptions);
}
