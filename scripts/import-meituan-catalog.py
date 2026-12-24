"""Import the shared Meituan catalog into an empty, migrated SQLite database."""
import argparse
import json
import pathlib
import sqlite3

root = pathlib.Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('database', type=pathlib.Path, help='path to an empty, migrated SQLite database')
args = parser.parse_args()
if not args.database.is_file():
    parser.error('database does not exist; create it with the Prisma migrations first')

data = json.loads((root / 'backend/prisma/meituan-catalog.json').read_text(encoding='utf-8'))
tables = ('shops', 'dishes', 'shop_listings', 'dish_listings')
con = sqlite3.connect(args.database)
con.execute('PRAGMA foreign_keys = ON')
with con:
    for table in tables:
        if con.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0]:
            raise SystemExit(f'{table} is not empty; use a separate empty database')
    for table in tables:
        rows = data[table]
        if not rows:
            continue
        columns = tuple(rows[0])
        actual = {row[1] for row in con.execute(f'PRAGMA table_info({table})')}
        if not set(columns) <= actual or any(tuple(row) != columns for row in rows):
            raise ValueError(f'invalid columns in {table}')
        names = ', '.join('"' + name.replace('"', '""') + '"' for name in columns)
        placeholders = ', '.join('?' for _ in columns)
        con.executemany(f'INSERT INTO {table} ({names}) VALUES ({placeholders})',
                        [tuple(row[column] for column in columns) for row in rows])
    if con.execute('PRAGMA foreign_key_check').fetchone():
        raise ValueError('foreign key check failed')
print('Imported 21 shops and 341 dishes.')
