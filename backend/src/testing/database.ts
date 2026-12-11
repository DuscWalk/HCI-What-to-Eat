import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { createPrismaClient, initializeDatabase } from '../db.js';

export const prismaCli = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
export async function deployMigrations(databaseUrl: string, schema?: string) {
  await promisify(execFile)(process.execPath, [prismaCli, 'migrate', 'deploy', ...(schema ? ['--schema', schema] : [])], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
}

export async function createTestDatabase(schema?: string) {
  const directory = await mkdtemp(join(tmpdir(), 'wte-catalog-'));
  const databaseUrl = `file:${join(directory, 'test.db')}`;
  const prisma = createPrismaClient(`${databaseUrl}?connection_limit=1`);
  try {
    await deployMigrations(databaseUrl, schema);
    await initializeDatabase(prisma);
    return { directory, databaseUrl, prisma, async close() {
      await prisma.$disconnect();
      await rm(directory, { recursive: true, force: true });
    } };
  } catch (error) {
    await prisma.$disconnect();
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
