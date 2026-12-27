"""Import the shared Meituan snapshot into a migrated SQLite database."""
import argparse
import json
import pathlib
import sqlite3
import time

root = pathlib.Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('database', type=pathlib.Path, help='path to a migrated SQLite database')
parser.add_argument('--archive-current', action='store_true',
                    help='retire the current menu and expire its candidates; back up the database first')
args = parser.parse_args()
if not args.database.is_file():
    parser.error('database does not exist; create it with the Prisma migrations first')

data = json.loads((root / 'backend/prisma/meituan-catalog.json').read_text(encoding='utf-8'))
tables = {'shops': 22, 'dishes': 367, 'shop_listings': 22, 'dish_listings': 367}
for table, expected in tables.items():
    if len(data[table]) != expected or len({row['id'] for row in data[table]}) != expected:
        raise ValueError(f'expected {expected} distinct IDs in {table}')
# A snapshot must be self-contained, even when the target contains older rows.
for table, key, parent in (('dishes', 'shop_id', 'shops'), ('shop_listings', 'shop_id', 'shops'),
                           ('dish_listings', 'dish_id', 'dishes'), ('dish_listings', 'shop_listing_id', 'shop_listings')):
    if {row[key] for row in data[table]} != {row['id'] for row in data[parent]}:
        raise ValueError(f'incomplete snapshot: {table}.{key}')

con = sqlite3.connect(args.database)
con.execute('PRAGMA foreign_keys = ON')
with con:
    con.execute('BEGIN IMMEDIATE')
    if 'archived' not in {row[1] for row in con.execute('PRAGMA table_info(shops)')}:
        raise SystemExit('missing shops.archived; apply the latest Prisma migrations first')
    for table in tables:
        if not args.archive_current and con.execute(f'SELECT 1 FROM {table} LIMIT 1').fetchone():
            raise SystemExit(f'{table} is not empty; use a separate empty database')
        rows = data[table]
        ids = [row['id'] for row in rows]
        placeholders = ', '.join('?' for _ in ids)
        if con.execute(f'SELECT 1 FROM {table} WHERE id IN ({placeholders}) LIMIT 1', ids).fetchone():
            raise SystemExit(f'{table} already contains snapshot IDs; import cancelled')
        columns = {row[1] for row in con.execute(f'PRAGMA table_info({table})')} - {'archived'}
        if table == 'shop_listings':
            columns -= {'distance_meters', 'delivery_fee_minimum_cents', 'delivery_fee_at_minimum_cents', 'delivery_fee_approximate'}
        if any(set(row) != columns for row in rows):
            raise ValueError(f'invalid columns in {table}')

    if args.archive_current:
        now = time.time_ns() // 1_000_000
        expired = con.execute("""UPDATE candidates SET status = 'EXPIRED', updated_at = ?, status_changed_at = ?
            WHERE status = 'ACTIVE' AND dish_id IN (
                SELECT d.id FROM dishes d JOIN shops s ON s.id = d.shop_id WHERE s.archived = 0
            )""", (now, now)).rowcount
        archived = con.execute('UPDATE shops SET archived = 1 WHERE archived = 0').rowcount

    for table in tables:
        rows = data[table]
        columns = tuple(rows[0])
        names = ', '.join('"' + name.replace('"', '""') + '"' for name in columns)
        placeholders = ', '.join('?' for _ in columns)
        values = [tuple(row[column] for column in columns) for row in rows]
        con.executemany(f'INSERT INTO {table} ({names}) VALUES ({placeholders})', values)
        active = 'archived = 0' if table == 'shops' else 'shop_id IN (SELECT id FROM shops WHERE archived = 0)'
        if set(con.execute(f'SELECT {names} FROM {table} WHERE {active}')) != set(values):
            raise ValueError(f'import verification failed for {table}')
    if con.execute('PRAGMA foreign_key_check').fetchone():
        raise ValueError('foreign key check failed')
    if con.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
        raise ValueError('integrity check failed')
if args.archive_current:
    print(f'Archived {archived} shops and expired {expired} candidates.')
print('Imported 22 shops and 367 dishes.')
