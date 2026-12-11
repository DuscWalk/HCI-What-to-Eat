import { PrismaClient } from '@prisma/client';

export const db = new PrismaClient(
  process.env.DATABASE_URL ? { datasourceUrl: process.env.DATABASE_URL } : undefined,
);
