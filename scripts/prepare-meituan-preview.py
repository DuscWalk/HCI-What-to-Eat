"""Prepare an isolated preview database from the local Meituan observations.

The original SQLite database is only read through the backup API. The isolated
copy replaces catalog rows and their dependent candidate/history rows; the
original database and account data remain untouched.
"""
import base64, hashlib, json, pathlib, re, sqlite3, uuid
from datetime import datetime
from xml.sax.saxutils import escape
from meituan_supplements import apply as apply_supplement
from meituan_three_shops import apply as apply_three_shops

ROOT=pathlib.Path(__file__).resolve().parents[1]
WORKSPACE=ROOT.parents[1]
SOURCE=WORKSPACE/'meituan-menu-lab/整合数据'
ASSETS=ROOT/'frontend/public/food/meituan-integrated'
DB_DIR=ROOT/'.local/meituan-preview'
ASSETS.mkdir(parents=True,exist_ok=True); DB_DIR.mkdir(parents=True,exist_ok=True)
original=ROOT/'backend/prisma/dev.db'
stamp=datetime.now().strftime('%Y%m%d-%H%M%S-%f')
backup=DB_DIR/f'original-{stamp}.db'; preview=DB_DIR/f'preview-{stamp}.db'
src=sqlite3.connect(f'{original.resolve().as_uri()}?mode=ro',uri=True)
for target in [backup,preview]:
    dest=sqlite3.connect(target); src.backup(dest); dest.close()
src.close()
full=json.loads((SOURCE/'合并数据.json').read_text(encoding='utf-8'))['stores']
simple={x['name']:x for x in json.loads((SOURCE/'简化菜单.json').read_text(encoding='utf-8'))['stores']}
assert len(full)==19 and sum(len(s['items']) for s in full)==291
category=['轻食沙拉','汉堡披萨','麻辣烫冒菜','奶茶咖啡','粉面饺子','米饭快餐','汉堡披萨','家常炒菜','汉堡披萨','米饭快餐','麻辣烫冒菜','粉面饺子','奶茶咖啡','粉面饺子','汉堡披萨','汉堡披萨','米饭快餐','家常炒菜','米饭快餐']
cat_by_name=dict(zip([s['name'] for s in full],category))
cat_by_name.update({
    '乡村基·川菜小炒（南京新街口店）': '米饭快餐、家常炒菜',
    '大米先生新鲜现炒(儿童医院店)': '米饭快餐、家常炒菜',
    '赛百味·三明治(江苏电视台店)': '汉堡披萨、轻食沙拉',
    '喜茶(南京金鹰珠江路店)': '奶茶咖啡、甜品饮品',
    '蜜雪冰城·现磨咖啡(南京大学广州路店)': '奶茶咖啡、甜品饮品',
})
def ident(kind,name): return str(uuid.uuid5(uuid.NAMESPACE_URL,'wte-meituan-preview:'+kind+':'+name))
def num(v):
    if v is None: return None
    m=re.search(r'\d+',str(v)); return int(m.group()) if m else None
def save_image(p):
    p=pathlib.Path(p)
    if not p.is_file(): return None
    b=p.read_bytes(); name=hashlib.sha256(b).hexdigest()[:24]+p.suffix.lower()
    dest=ASSETS/name
    if not dest.exists(): dest.write_bytes(b)
    return '/food/meituan-integrated/'+name
def resolve_image(obs):
    data=obs['data']; path=data.get('imagePath') or data.get('imageUrl') or data.get('image')
    if not path or path.startswith('http'): return None
    if path.startswith('/food/'): return save_image(ROOT/'frontend/public'/path.lstrip('/'))
    return save_image((WORKSPACE/obs['source']).parent/path)
def shop_image(s):
    img=s['shop'].get('image')
    if not img: return None
    if 'screenshot' in img:
        source=WORKSPACE/img['screenshot']; path=save_image(source); assert path
        # Browser viewBox shows the recorded image region without changing the screenshot.
        x1,y1,x2,y2=img['cropXYXY']
        # Screenshot dimensions are read, not assumed.
        from PIL import Image
        with Image.open(source) as im: width,height=im.size
        embedded=base64.b64encode(source.read_bytes()).decode('ascii')
        svg=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x1} {y1} {x2-x1} {y2-y1}"><image href="data:image/png;base64,{embedded}" x="0" y="0" width="{width}" height="{height}"/></svg>'
        name=hashlib.sha256(svg.encode()).hexdigest()[:24]+'.svg'; (ASSETS/name).write_text(svg,encoding='utf-8'); return '/food/meituan-integrated/'+name
    p=img.get('path',''); origin=img.get('relativeTo','')
    if p.startswith('/food/'): return save_image(ROOT/'frontend/public'/p.lstrip('/'))
    if p.startswith('http'): return None
    return save_image((WORKSPACE/origin).parent/p)

con=sqlite3.connect(preview); con.execute('pragma foreign_keys=on')
with con:
    # Only the preview copy is cleared. User accounts/settings remain present.
    for t in ['record_dishes','records','candidate_group_shops','candidates','dish_semantics','dish_listings','shop_listings','dishes','shops']:
        con.execute(f'DELETE FROM {t}')
    for store in full:
        name=store['name']; summary=simple[name]; info=summary['shop']; sid=ident('shop',name); lid=ident('listing',name)
        if name == '南京大牌档（鼓楼紫峰店）': continue
        category=cat_by_name[name]; image=shop_image(summary); assert image, name
        if name == '沙县小吃(中山路店)': category='米饭快餐、粉面饺子'
        con.execute('INSERT INTO shops(id,name,image_url,category,distance_meters,created_at,updated_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',(sid,name,image,category,info['distanceMeters']))
        fee=info['deliveryFeeCents']
        if fee is None and info.get('deliveryFeeText')=='免配送费': fee=0
        con.execute('INSERT INTO shop_listings(id,shop_id,platform_code,availability,eta_minutes,delivery_fee_cents,rating_tenths,sales_count,negative_review_rate_permille,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',(lid,sid,'MEITUAN','AVAILABLE',info['etaMinutes'],fee,round(info['rating']*10) if info['rating'] is not None else None,num(info['monthlySales']),None))
        for item in store['items']:
            if name == 'Super Model超模厨房（南京新街口店）' and '品牌' in str(item['observations'][-1]['data'].get('category') or (item['observations'][-1]['data'].get('categories') or [''])[0]): continue
            dish=item['name']; price=item['selected_price']['data']['priceCents']; did=ident('dish',name+':'+dish); dlid=ident('dish-listing',name+':'+dish)
            image=next((v for obs in reversed(item['observations']) if (v:=resolve_image(obs))),None); assert image,(name,dish)
            obs=item['observations'][-1]['data']; cats=obs.get('category') or (obs.get('categories') or [None])[0]
            sales=obs.get('monthlySalesText',obs.get('sales',obs.get('salesCount')))
            note=' '.join(str(obs.get(k) or '') for k in ['availabilityNote','note','notes','action'])
            availability='UNAVAILABLE' if any(x in note for x in ['已售罄','非可售时间','已下架']) else 'AVAILABLE'
            con.execute('INSERT INTO dishes(id,shop_id,name,image_url,category,description,portion,created_at,updated_at) VALUES(?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',(did,sid,dish,image,cats,obs.get('description'), 'REGULAR'))
            # Existing demo workflow expects complete components for comparison; 0 means
            # these unrecorded components are not included, not that checkout is free.
            con.execute('INSERT INTO dish_listings(id,dish_id,shop_id,shop_listing_id,availability,price_cents,packaging_fee_cents,discount_cents,sales_count,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',(dlid,did,sid,lid,availability,price,0,0,num(sales)))
    assert apply_supplement(con)==(27,1)
    assert apply_three_shops(con)==(3,40)
    assert con.execute('select count(*) from shops').fetchone()[0]==21
    assert con.execute('select count(*) from dishes').fetchone()[0]==341
    assert not con.execute('pragma foreign_key_check').fetchall()
assert con.execute('pragma integrity_check').fetchone()[0]=='ok'
con.close()
print(json.dumps({'original':str(original),'backup':str(backup),'preview':str(preview),'shops':21,'dishes':341,'assets':str(ASSETS)},ensure_ascii=False,indent=2))
