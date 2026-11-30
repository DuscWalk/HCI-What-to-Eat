import 'dotenv/config';
import { createPrismaClient, initializeDatabase } from '../db.js';
import { seedDemo } from './seed.js';

const prisma = createPrismaClient();
try {
  await initializeDatabase(prisma);
  console.log('Fictional local demo catalog seeded:', await seedDemo(prisma));
} finally {
  await prisma.$disconnect();
}
