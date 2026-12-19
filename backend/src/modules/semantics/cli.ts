import 'dotenv/config';
import { z } from 'zod';
import { createPrismaClient, initializeDatabase } from '../../db.js';
import { createProvider } from './provider.js';
import { runPending, scan } from './jobs.js';

// Operational commands only. No public HTTP trigger and no personal data printed.
async function main() {
  const db = createPrismaClient();
  const now = new Date();
  const args = process.argv.slice(2);
  const provider = createProvider();
  const limit = z.coerce.number().int().min(1).max(200).parse(args.find(a => a.startsWith('--batches='))?.slice(10) ?? 1);
  try {
    await initializeDatabase(db);
    if (args.some(arg => !/^--(scan|dry-run|batches=\d+)$/.test(arg))) throw new Error('Unknown option');
    if (args.includes('--scan') || args.includes('--dry-run')) console.log(await scan(db, now, provider?.version, args.includes('--dry-run')));
    if (!args.includes('--dry-run')) for (let i = 0; i < limit; i++) {
      const report = await runPending(db, new Date(), provider, 10);
      console.log(report);
      if (report.failed) { process.exitCode = 1; break; }
      if (!report.claimed) break;
    }
  } finally { await db.$disconnect(); }
}
void main().catch(() => { console.error('Diet command failed: check model, input and database configuration.'); process.exitCode = 1; });
