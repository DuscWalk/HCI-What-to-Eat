import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { preHandlerAsyncHookHandler } from 'fastify';
import { AppError } from './errors.js';

export const SESSION_COOKIE_NAME = 'wte_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type AuthSession = { userId: string; sessionId: string; expiresAt: Date };

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthSession | null;
  }
}

export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function issueSession(tx: Prisma.TransactionClient, userId: string, now: Date) {
  const token = generateSessionToken();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await tx.session.create({ data: { id: randomUUID(), userId, tokenHash: hashSessionToken(token), createdAt: now, expiresAt } });
  return { token, expiresAt };
}

export async function resolveSession(
  prisma: PrismaClient,
  token: string | undefined,
  now: Date,
): Promise<AuthSession | null> {
  if (!token) return null;

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    select: { id: true, userId: true, expiresAt: true },
  });
  if (!session || !(session.expiresAt > now)) return null;
  return { userId: session.userId, sessionId: session.id, expiresAt: session.expiresAt };
}

export function requireSession(
  prisma: PrismaClient,
  now: () => Date = () => new Date(),
): preHandlerAsyncHookHandler {
  return async (request) => {
    const auth = await resolveSession(prisma, request.cookies[SESSION_COOKIE_NAME], now());
    if (!auth) throw new AppError('SESSION_REQUIRED');
    request.auth = auth;
  };
}
