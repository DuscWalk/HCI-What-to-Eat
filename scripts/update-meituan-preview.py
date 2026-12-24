"""Apply the user's specific catalog removals to the existing isolated preview."""
import pathlib, sqlite3
from datetime import datetime

root=pathlib.Path(__file__).resolve().parents[1]
preview=root/'.local/meituan-preview/preview-20261225-014358-249283.db'
backup=preview.with_name('before-user-adjustments-'+datetime.now().strftime('%Y%m%d-%H%M%S-%f')+'.db')
connection=sqlite3.connect(preview,timeout=15)
with sqlite3.connect(backup) as dest: connection.backup(dest)
connection.execute('pragma foreign_keys=on')
with connection:
    connection.execute('BEGIN IMMEDIATE')
    name='南京大牌档（鼓楼紫峰店）'
    shop=connection.execute('select id from shops where name=?',(name,)).fetchall()
    assert len(shop)==1
    shopid=shop[0][0]
    brand=connection.execute("select d.id from dishes d join shops s on s.id=d.shop_id where s.name=? and d.category like ?",('Super Model超模厨房（南京新街口店）','%品牌%')).fetchall()
    assert len(brand)==8
    dishids=[x[0] for x in connection.execute('select id from dishes where shop_id=?',(shopid,))]+[x[0] for x in brand]
    assert len(dishids)==17
    slots=','.join('?' for _ in dishids)
    for table,column in [('candidates','dish_id'),('record_dishes','dish_id')]:
        assert connection.execute(f'select count(*) from {table} where {column} in ({slots})',dishids).fetchone()[0]==0, f'{table} contains user data'
    assert connection.execute('select count(*) from records where shop_id=?',(shopid,)).fetchone()[0]==0
    assert connection.execute('select count(*) from candidate_group_shops where shop_id=?',(shopid,)).fetchone()[0]==0
    connection.execute(f'delete from dish_semantics where dish_id in ({slots})',dishids)
    connection.execute(f'delete from dish_listings where dish_id in ({slots})',dishids)
    connection.execute(f'delete from dishes where id in ({slots})',dishids)
    connection.execute('delete from shop_listings where shop_id=?',(shopid,))
    connection.execute('delete from shops where id=?',(shopid,))
    cursor=connection.execute('update shops set category=?,updated_at=CURRENT_TIMESTAMP where name=?',('米饭快餐、粉面饺子','沙县小吃(中山路店)'))
    assert cursor.rowcount==1
    assert connection.execute('select count(*) from shops').fetchone()[0]==18
    assert connection.execute('select count(*) from dishes').fetchone()[0]==274
    assert not connection.execute('pragma foreign_key_check').fetchall()
assert connection.execute('pragma integrity_check').fetchone()[0]=='ok'
connection.close()
print('已更新预览数据库；备份：',backup)
