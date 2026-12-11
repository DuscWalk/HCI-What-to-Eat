import { setTimeout as sleep } from 'node:timers/promises';
import type { Prisma, PrismaClient } from '@prisma/client';
import { AppError } from './errors.js';

type WriteTransactionOptions = {
  maxRetries?: number;
  initialDelayMs?: number;
};

const sqliteLockMessage = /SQLITE_(?:BUSY|LOCKED)\b|SQLITE_(?:BUSY|LOCKED)_|database(?: table| schema)? is locked/i;

function isSqliteBusy(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { code, meta } = error as Error & { code?: string; meta?: { code?: string } };
  if (code === 'P2034' || code === 'P1008') return true;

  // Prisma raw query errors can carry SQLite's numeric (possibly extended) result code.
  const resultCode = Number(meta?.code) & 0xff;
  return (code === 'P2010' && (resultCode === 5 || resultCode === 6)) ||
    sqliteLockMessage.test(code ?? '') || sqliteLockMessage.test(error.message);
}

export async function runSqliteWriteTransaction<T>(
  prisma: PrismaClient,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  { maxRetries = 3, initialDelayMs = 25 }: WriteTransactionOptions = {},
): Promise<T> {
  if (!Number.isSafeInteger(maxRetries) || maxRetries < 0 || !Number.isFinite(initialDelayMs) || initialDelayMs < 0) {
    throw new RangeError('Invalid SQLite write retry options.');
  }

  for (let attempt = 0; ; attempt++) {
    try {
      // Prisma 6's native SQLite engine uses BEGIN IMMEDIATE before invoking fn.
      // Keep external side effects outside fn: the entire transaction can be replayed.
      return await prisma.$transaction(fn);
    } catch (error) {
      if (!isSqliteBusy(error)) throw error;
      if (attempt === maxRetries) throw new AppError('DATABASE_BUSY');
      await sleep(Math.min(250, initialDelayMs * 2 ** attempt));
    }
  }
}
