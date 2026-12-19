import type { Prisma, PrismaClient } from '@prisma/client';
import { loadCatalog } from './catalog.service.js';
import type { CatalogEntry } from './catalog.types.js';

type Revision = { connection: string; external: bigint; local: bigint };
// One public menu per app database. Never cache settings, history or ranked results.
const menus = new WeakMap<PrismaClient, Revision & { entries: readonly CatalogEntry[] }>();

/** Only for read snapshots. Check the revision and read the menu in the same transaction. */
export async function readCatalogSnapshot(db: PrismaClient, tx: Prisma.TransactionClient) {
  // Both SQLite counters are connection-relative. A TEMP row distinguishes pooled or
  // reopened connections, without changing the persistent schema or application data.
  await tx.$executeRaw`CREATE TEMP TABLE IF NOT EXISTS wte_menu_connection AS SELECT hex(randomblob(16)) AS id`;
  const [revision] = await tx.$queryRaw<Revision[]>`
    SELECT id AS connection, data_version AS external, total_changes() AS local
    FROM temp.wte_menu_connection CROSS JOIN pragma_data_version`;
  if (!revision) return loadCatalog(tx);
  const menu = menus.get(db);
  // data_version covers other connections (including imports); total_changes covers this one.
  if (menu && menu.connection === revision.connection && menu.external === revision.external
    && menu.local === revision.local) return menu.entries;
  const entries = await loadCatalog(tx);
  menus.set(db, { ...revision, entries });
  return entries;
}
