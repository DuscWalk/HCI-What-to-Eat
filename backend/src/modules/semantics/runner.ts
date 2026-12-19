import type { PrismaClient } from '@prisma/client';
import { runPending, scan } from './jobs.js';
import { createProvider } from './provider.js';

// One non-overlapping worker for this course deployment. A manual CLI run uses
// the same durable leases. API requests never wait for a model or a timer.
export function startWorker(db: PrismaClient, env: NodeJS.ProcessEnv = process.env) {
  if (env.WTE_DIET_WORKER === 'off') return async () => {};
  const provider = createProvider(env);
  let day = '';
  let running: Promise<void> | undefined;
  let stopped = false;
  async function tick() {
    const now = new Date();
    const date = now.toISOString().slice(0, 10);
    if (day !== date) {
      await scan(db, now, provider?.version);
      day = date;
    }
    const report = await runPending(db, now, provider, 10);
    if (report.failed) console.warn(`Diet analysis: ${report.failed} queued for retry`);
  }
  function wake() {
    if (stopped || running) return;
    running = tick().catch(() => { console.warn('Diet worker deferred a batch'); }).finally(() => { running = undefined; });
  }
  const timer = setInterval(wake, 60000);
  timer.unref();
  wake();
  return async () => { stopped = true; clearInterval(timer); await running; };
}
