import { PrismaClient } from '@prisma/client';

export function createPrismaClient(databaseUrl = process.env.DATABASE_URL): PrismaClient {
  if (databaseUrl === undefined) return new PrismaClient();
  // Prisma's SQLite transactions use BEGIN IMMEDIATE, even for read snapshots.
  // Queue concurrent home requests in the pool instead of blocking one another
  // on the file lock. Preserve explicit pool settings and other URL options.
  if (databaseUrl.startsWith('file:') && !/[?&]connection_limit=/.test(databaseUrl)) {
    databaseUrl += `${databaseUrl.includes('?') ? '&' : '?'}connection_limit=1`;
  }
  return new PrismaClient({ datasourceUrl: databaseUrl });
}

export async function initializeDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.$connect();
  // The native SQLite connector also enables foreign keys on new pool connections.
  await prisma.$executeRaw`PRAGMA foreign_keys = ON`;
  const [pragma] = await prisma.$queryRaw<{ foreign_keys: bigint | number }[]>`PRAGMA foreign_keys`;
  if (Number(pragma?.foreign_keys) !== 1) {
    throw new Error('SQLite foreign key enforcement is disabled.');
  }
}
