"""Back up and rehearse before adding three screenshot-sourced stores."""
import pathlib, sqlite3
from datetime import datetime
from meituan_three_shops import MI, LU, SA, apply

ROOT=pathlib.Path(__file__).resolve().parents[1]
DB=ROOT/'.local/meituan-preview/preview-20261225-014358-249283.db'
stamp=datetime.now().strftime('%Y%m%d-%H%M%S-%f')
backup=DB.with_name('before-three-shops-'+stamp+'.db')
trial=DB.with_name('three-shops-rehearsal-'+stamp+'.db')
live=sqlite3.connect(DB,timeout=15)
for target in [backup,trial]:
    with sqlite3.connect(target) as dest: live.backup(dest)
def check(con):
    assert con.execute('select count(*) from shops').fetchone()[0]==21
    assert con.execute('select count(*) from dishes').fetchone()[0]==341
    for name,count in [(MI,14),(LU,14),(SA,12)]:
        assert con.execute('select count(*) from dishes d join shops s on d.shop_id=s.id where s.name=?',(name,)).fetchone()[0]==count,name
    assert not con.execute('pragma foreign_key_check').fetchall()
    assert con.execute('pragma integrity_check').fetchone()[0]=='ok'
with sqlite3.connect(trial,timeout=15) as db:
    db.execute('pragma foreign_keys=on'); assert apply(db)==(3,40); check(db)
live.execute('pragma foreign_keys=on')
with live:
    live.execute('BEGIN IMMEDIATE')
    before=live.execute('select count(*) from candidates').fetchone()[0]
    assert apply(live)==(3,40)
    assert live.execute('select count(*) from candidates').fetchone()[0]==before
    check(live)
live.close()
print(f'新增3家店、40项商品，备份：{backup}')
