"""Back up, rehearse on a clone, then update the active local preview catalog."""
import pathlib, sqlite3
from datetime import datetime
from meituan_supplements import HEY, LAO, apply

ROOT=pathlib.Path(__file__).resolve().parents[1]
DB=ROOT/'.local/meituan-preview/preview-20261225-014358-249283.db'
stamp=datetime.now().strftime('%Y%m%d-%H%M%S-%f')
backup=DB.with_name('before-screenshot-menus-'+stamp+'.db')
rehearsal=DB.with_name('screenshot-menus-rehearsal-'+stamp+'.db')
live=sqlite3.connect(DB,timeout=15)
for target in [backup,rehearsal]:
    with sqlite3.connect(target) as dest: live.backup(dest)

def check(con):
    assert con.execute('select count(*) from shops').fetchone()[0]==18
    for name,count in [(HEY,16),(LAO,18)]:
        assert con.execute('select count(*) from dishes d join shops s on d.shop_id=s.id where s.name=?',(name,)).fetchone()[0]==count,name
    assert con.execute('select count(*) from dishes').fetchone()[0]==301
    assert con.execute('select count(*) from dish_listings dl join shops s on dl.shop_id=s.id where s.name=? and dl.availability<>?',(LAO,'AVAILABLE')).fetchone()[0]==0
    assert con.execute('select price_cents from dish_listings dl join dishes d on d.id=dl.dish_id join shops s on s.id=d.shop_id where s.name=? and d.name=?',(HEY,'生打椰拉面')).fetchone()[0]==1650
    assert not con.execute('pragma foreign_key_check').fetchall()
    assert con.execute('pragma integrity_check').fetchone()[0]=='ok'

with sqlite3.connect(rehearsal,timeout=15) as trial:
    trial.execute('pragma foreign_keys=on')
    assert apply(trial)==(27,1)
    check(trial)
live.execute('pragma foreign_keys=on')
with live:
    live.execute('BEGIN IMMEDIATE')
    before=live.execute('select count(*) from candidates').fetchone()[0]
    assert apply(live)==(27,1)
    assert live.execute('select count(*) from candidates').fetchone()[0]==before
    check(live)
live.close()
print(f'更新成功：喜茶16项，老乡鸡18项，共301项。备份：{backup}')
