import { PrismaClient } from '@prisma/client';

export function createPrismaClient(databaseUrl?: string): PrismaClient {
  return databaseUrl === undefined ? new PrismaClient() : new PrismaClient({ datasourceUrl: databaseUrl });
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
