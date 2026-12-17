import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Prisma, type PrismaClient } from '@prisma/client';
import { hashSessionToken, issueSession, resolveSession } from '../../common/auth.js';
import { AppError } from '../../common/errors.js';
import { runSqliteWriteTransaction } from '../../common/sqliteLock.js';
import { DEFAULT_USER_SETTINGS, serializeSettings, type AccountCredentials } from './profile.schemas.js';

const deriveKey = promisify(scrypt);
const dummySalt = randomBytes(16).toString('hex');
const dummyKey = randomBytes(64).toString('hex');

export async function currentAccount(prisma: PrismaClient, token: string | undefined, now: Date) {
  const session = await resolveSession(prisma, token, now);
  if (!session) return null;
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { id: true, username: true } });
  return user?.username ? { id: user.id, username: user.username } : null;
}

export async function registerAccount(prisma: PrismaClient, { username, password }: AccountCredentials, now: Date) {
  const salt = randomBytes(16).toString('hex');
  const hash = (await deriveKey(password, salt, 64) as Buffer).toString('hex');
  const account = { id: randomUUID(), username };
  try {
    const session = await runSqliteWriteTransaction(prisma, async tx => {
      await tx.user.create({ data: { ...account, passwordHash: `${salt}:${hash}`, createdAt: now } });
      await tx.userSetting.create({ data: { userId: account.id, ...serializeSettings(DEFAULT_USER_SETTINGS), updatedAt: now } });
      return issueSession(tx, account.id, now);
    });
    return { account, session };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new AppError('USERNAME_TAKEN');
    throw error;
  }
}

export async function loginAccount(prisma: PrismaClient, { username, password }: AccountCredentials, now: Date) {
  const user = await prisma.user.findUnique({ where: { username }, select: { id: true, passwordHash: true } });
  const [salt = dummySalt, hash = dummyKey] = user?.passwordHash?.split(':') ?? [];
  const supplied = await deriveKey(password, salt, 64) as Buffer;
  if (!timingSafeEqual(supplied, Buffer.from(hash, 'hex')) || !user?.passwordHash) throw new AppError('INVALID_CREDENTIALS');
  const session = await runSqliteWriteTransaction(prisma, tx => issueSession(tx, user.id, now));
  return { account: { id: user.id, username }, session };
}

export async function revokeAccountSession(prisma: PrismaClient, token: string | undefined) {
  if (token) await runSqliteWriteTransaction(prisma, tx => tx.session.deleteMany({ where: { tokenHash: hashSessionToken(token) } }));
}
