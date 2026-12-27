"""Import the shared Ele.me delivery details into a migrated catalog."""

import argparse
import json
from pathlib import Path
import sqlite3
from time import time_ns
from uuid import NAMESPACE_URL, uuid5


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=Path, help='path to a migrated SQLite catalog')
    args = parser.parse_args()
    if not args.database.is_file():
        parser.error('database does not exist')

    snapshot = Path(__file__).resolve().parents[1] / 'backend/prisma/eleme-delivery.json'
    shops = json.loads(snapshot.read_text(encoding='utf-8'))
    if len({shop['shopId'] for shop in shops}) != len(shops):
        parser.error('duplicate shop IDs in the delivery snapshot')
    now = time_ns() // 1_000_000

    con = sqlite3.connect(args.database)
    try:
        with con:
            con.execute('PRAGMA foreign_keys = ON')
            con.execute('BEGIN IMMEDIATE')
            for shop in shops:
                shop_id = shop['shopId']
                current = con.execute('SELECT name FROM shops WHERE id = ? AND archived = 0', (shop_id,)).fetchone()
                if current != (shop['shopName'],):
                    raise ValueError(f'Meituan catalog is missing the expected shop: {shop["shopName"]}')
                listing_id = str(uuid5(NAMESPACE_URL, f'what-to-eat:eleme:{shop_id}'))
                con.execute("""
                    INSERT INTO shop_listings (
                        id, shop_id, platform_code, eta_minutes, distance_meters, delivery_fee_cents,
                        delivery_fee_minimum_cents, delivery_fee_at_minimum_cents, delivery_fee_approximate,
                        created_at, updated_at
                    ) VALUES (?, ?, 'ELEME', ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (shop_id, platform_code) DO UPDATE SET
                        eta_minutes = excluded.eta_minutes,
                        distance_meters = excluded.distance_meters,
                        delivery_fee_cents = excluded.delivery_fee_cents,
                        delivery_fee_minimum_cents = excluded.delivery_fee_minimum_cents,
                        delivery_fee_at_minimum_cents = excluded.delivery_fee_at_minimum_cents,
                        delivery_fee_approximate = excluded.delivery_fee_approximate,
                        updated_at = excluded.updated_at
                    """, (
                        listing_id, shop_id, shop['etaMinutes'], shop['distanceMeters'], shop['deliveryFeeCents'],
                        shop.get('deliveryFeeMinimumCents'), shop.get('deliveryFeeAtMinimumCents'),
                        shop.get('deliveryFeeApproximate', False), now, now,
                    ))
    except (ValueError, sqlite3.Error) as error:
        parser.exit(1, f'Ele.me delivery import rolled back: {error}\n')
    finally:
        con.close()
    print(f'Imported Ele.me delivery details for {len(shops)} shops.')


if __name__ == '__main__':
    main()
