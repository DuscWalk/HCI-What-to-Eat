import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient, SemanticJob } from '@prisma/client';
import { runSqliteWriteTransaction } from '../../common/sqliteLock.js';
import { loadCatalog } from '../catalog/catalog.service.js';
import { getTrustedProfileContext } from '../profile/profile.service.js';
import { loadRecommendationHistory } from '../records/records.service.js';
import { digest, fingerprint, menuFields, type DishFacts } from './evidence.js';
import { candidates, evidenceIndex, historyFingerprint, loadMealContext, summarize } from './profile.js';
import { validateFeatures, type SemanticProvider } from './provider.js';

const LEASE_MS = 180000;
const MAX_RETRIES = 5;
const datePlus = (date: Date, ms: number) => new Date(date.getTime() + ms);
const token = ({ key, lease, fingerprint }: SemanticJob) => ({ key, lease, fingerprint });
const dishFields = { name: true, category: true, description: true, tasteTagsJson: true, shop: { select: { category: true } } } as const;
function facts(row: { name: string; category: string | null; description: string | null; tasteTagsJson: string | null; shop: { category: string | null } }): DishFacts {
  return { name: row.name, category: row.category, description: row.description, shopCategory: row.shop.category,
    tasteTags: row.tasteTagsJson ? JSON.parse(row.tasteTagsJson) as string[] : null };
}

// Discover dirty entries on import/startup and once per day. Price and sales edits do not invalidate evidence.
export async function scan(db: PrismaClient, now: Date, version?: string, dryRun = false) {
  const tasks: { key: string; fingerprint: string; nextRunAt: Date }[] = [];
  if (version) {
    const dishes = await db.dish.findMany({ where: { shop: { archived: false } }, select: { ...dishFields, id: true, semantics: { select: { fingerprint: true, version: true } } } });
    for (const dish of dishes) {
      const hash = fingerprint(facts(dish));
      if (dish.semantics?.fingerprint === hash && dish.semantics.version === version) continue;
      tasks.push({ key: `dish:${dish.id}`, fingerprint: digest([hash, version]), nextRunAt: now });
    }
  }
  // The event queue handles individual writes. Catch up existing accounts on first
  // deployment and when menu evidence changes, without reprocessing every user daily.
  const settings = await db.userSetting.findMany({ select: { userId: true, consentsJson: true } });
  const enabled = settings.filter(row => JSON.parse(row.consentsJson).history === true).map(row => row.userId);
  if (enabled.length) {
    const latest = await db.dishSemantic.aggregate({ _max: { updatedAt: true } });
    const snapshots = await db.dietSnapshot.findMany({ select: { userId: true, updatedAt: true } });
    const published = new Map(snapshots.map(row => [row.userId, row.updatedAt]));
    const records = await db.record.groupBy({ by: ['userId'], where: { userId: { in: enabled },
      kind: { in: ['SELECTED', 'PREVIOUSLY_ORDERED'] }, useForRecommendation: true, deletedAt: null, occurredAt: { lte: now } },
      _count: { _all: true }, _max: { createdAt: true, occurredAt: true } });
    for (const { userId, _count, _max } of records) {
      if (_count._all < 3) continue;
      const previous = published.get(userId);
      if (previous && [latest._max.updatedAt, _max.createdAt, _max.occurredAt].every(time => !time || time <= previous)) continue;
      tasks.push({ key: `user:${userId}`, fingerprint: randomUUID(), nextRunAt: now });
    }
  }
  if (!dryRun) {
    // Short, bounded transactions; avoid a write lock during the full scan.
    for (let i = 0; i < tasks.length; i += 30) {
      await runSqliteWriteTransaction(db, async tx => {
        for (const task of tasks.slice(i, i + 30)) {
          const where = { key: task.key };
          const previous = await tx.semanticJob.findUnique({ where });
          if (!previous) await tx.semanticJob.create({ data: task });
          else if (task.key.startsWith('dish:') && previous.fingerprint !== task.fingerprint) {
            await tx.semanticJob.update({ where, data: { ...task, attempts: 0, failure: null, lease: null } });
          }
        }
      });
    }
  }
  return { dishes: tasks.filter(t => t.key.startsWith('dish:')).length, users: tasks.filter(t => t.key.startsWith('user:')).length };
}

async function claim(db: PrismaClient, prefix: string, now: Date, limit: number) {
  return runSqliteWriteTransaction(db, async tx => {
    const due = await tx.semanticJob.findMany({ where: { key: { startsWith: prefix }, nextRunAt: { lte: now } },
      orderBy: [{ nextRunAt: 'asc' }, { key: 'asc' }], take: limit });
    if (!due.length) return [];
    const lease = randomUUID();
    await tx.semanticJob.updateMany({ where: { key: { in: due.map(j => j.key) } }, data: { lease, nextRunAt: datePlus(now, LEASE_MS) } });
    return due.map(job => ({ ...job, lease }));
  });
}
async function releaseFailure(db: PrismaClient, jobs: SemanticJob[], now: Date) {
  for (const job of jobs) {
    const attempts = job.attempts + 1;
    const retry = attempts >= MAX_RETRIES ? 86400000 : 60000 * 2 ** attempts;
    await db.semanticJob.updateMany({ where: token(job), data: { lease: null, attempts: Math.min(MAX_RETRIES, attempts),
      nextRunAt: datePlus(now, retry), failure: 'ANALYSIS_FAILED' } });
  }
}
async function storeMenu(tx: Prisma.TransactionClient, dishId: string, hash: string, version: string, answer: unknown) {
  const row = await tx.dish.findUnique({ where: { id: dishId, shop: { archived: false } }, select: dishFields });
  if (!row || fingerprint(facts(row)) !== hash) return false;
  const features = validateFeatures(facts(row), answer);
  const data = { fingerprint: hash, version, featuresJson: JSON.stringify(features) };
  await tx.dishSemantic.upsert({ where: { dishId }, create: { dishId, ...data }, update: data });
  return true;
}
// Reserve a call before leaving the process. A timeout or a crash can still cost money.
async function reserve(db: PrismaClient, now: Date, limit: number) {
  const day = now.toISOString().slice(0, 10);
  return runSqliteWriteTransaction(db, async tx => {
    await tx.semanticBudget.upsert({ where: { day }, create: { day }, update: {} });
    return (await tx.semanticBudget.updateMany({ where: { day, calls: { lt: limit } }, data: { calls: { increment: 1 } } })).count === 1;
  });
}

async function analyze(db: PrismaClient, tasks: SemanticJob[], provider: SemanticProvider, now: Date) {
  const ready: { id: string; job: SemanticJob; hash: string; input: ReturnType<typeof menuFields> }[] = [];
  for (const job of tasks) {
    const id = job.key.slice(5);
    const dish = await db.dish.findUnique({ where: { id, shop: { archived: false } }, select: dishFields });
    const hash = dish && fingerprint(facts(dish));
    if (!dish || !hash || digest([hash, provider.version]) !== job.fingerprint) {
      await db.semanticJob.deleteMany({ where: token(job) });
    } else ready.push({ id, job, hash, input: menuFields(facts(dish)) });
  }
  if (!ready.length) return 0;
  if (!await reserve(db, now, provider.dailyLimit)) {
    const tomorrow = new Date((Math.floor(now.getTime() / 86400000) + 1) * 86400000);
    await db.semanticJob.updateMany({ where: { lease: tasks[0]!.lease }, data: { lease: null, nextRunAt: tomorrow } });
    return 0;
  }
  const answers = await provider.menu(ready.map(item => item.input));
  if (answers.length !== ready.length) throw new Error('Batch mismatch');
  return runSqliteWriteTransaction(db, async tx => {
    let published = 0;
    for (const [i, item] of ready.entries()) {
      if (!(await tx.semanticJob.deleteMany({ where: token(item.job) })).count) continue;
      if (await storeMenu(tx, item.id, item.hash, provider.version, answers[i])) published++;
    }
    return published;
  });
}

// Private aggregation uses validated menu features and authorized meals, never an external API.
async function publish(db: PrismaClient, job: SemanticJob, now: Date) {
  const userId = job.key.slice(5);
  const setting = await db.userSetting.findUnique({ where: { userId }, select: { userId: true } });
  const enabled = setting && (await getTrustedProfileContext(db, userId)).consents.history;
  const history = enabled ? await loadRecommendationHistory({ tx: db, userId, now }) : [];
  if (history.length < 3) {
    await db.semanticJob.deleteMany({ where: token(job) });
    return 0;
  }
  const catalog = await loadCatalog(db);
  const { meals, entries } = await loadMealContext(db, catalog, history, now, userId);
  const index = evidenceIndex(entries, new Set());
  const concepts = candidates(summarize(meals, index, now)).map(candidate => candidate.name);
  const hash = digest([historyFingerprint(meals, index), concepts]);
  return runSqliteWriteTransaction(db, async tx => {
    // Edits and revocation change/remove this token inside their own transaction.
    if (!(await tx.semanticJob.deleteMany({ where: token(job) })).count) return 0;
    if (!(await getTrustedProfileContext(tx, userId)).consents.history) return 0;
    const previous = await tx.dietSnapshot.findUnique({ where: { userId }, select: { fingerprint: true } });
    if (previous?.fingerprint === hash) {
      await tx.dietSnapshot.update({ where: { userId }, data: { updatedAt: now } });
      return 0;
    }
    const values = { fingerprint: hash, summaryJson: JSON.stringify({ concepts }), updatedAt: now };
    await tx.dietSnapshot.upsert({ where: { userId }, create: { userId, ...values }, update: values });
    return 1;
  });
}

export async function runPending(db: PrismaClient, now: Date, provider?: SemanticProvider, batchSize = 4) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 12) throw new RangeError('Invalid batch size');
  const report = { dishes: 0, users: 0, failed: 0, claimed: 0 };
  const tasks = provider ? await claim(db, 'dish:', now, batchSize) : [];
  report.claimed += tasks.length;
  if (provider && tasks.length) {
    try { report.dishes = await analyze(db, tasks, provider, now); }
    catch { await releaseFailure(db, tasks, now); report.failed += tasks.length; }
  }
  for (const job of await claim(db, 'user:', now, batchSize)) {
    report.claimed++;
    try { report.users += await publish(db, job, now); }
    catch { await releaseFailure(db, [job], now); report.failed++; }
  }
  return report;
}
