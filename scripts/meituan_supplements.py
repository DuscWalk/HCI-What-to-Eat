"""Menu items transcribed from the six user-provided screenshots.

Images are source screenshot regions embedded in SVG viewBoxes; no reconstructed
product image is substituted. Gray sold-out banners are outside each viewBox.
"""
import base64, hashlib, pathlib, sqlite3, uuid
from PIL import Image

ROOT=pathlib.Path(__file__).resolve().parents[1]
SOURCE=ROOT.parents[1]/'meituan-menu-lab/整合数据/喜茶老乡鸡截图'
ASSETS=ROOT/'frontend/public/food/meituan-integrated'
HEY='喜茶(南京金鹰珠江路店)'
LAO='老乡鸡（南京珠江路金鹰国际店）'

# shop, name, category, price in cents, displayed monthly sales lower bound,
# screenshot name, image rectangle (left, top, right, bottom)
ITEMS=[
 (HEY,'雪域·牦牛乳怡安莫','推荐榜',2050,53,'heytea-1.png',(288,830,603,1145)),
 (HEY,'手打米糯糯·牛乳茶','推荐榜',2450,73,'heytea-1.png',(288,1187,603,1502)),
 (HEY,'芋泥波波牛乳2018','推荐榜',2450,97,'heytea-1.png',(288,1545,603,1860)),
 (HEY,'烤黑糖波波牛乳茶','推荐榜',1750,400,'heytea-1.png',(288,1903,603,2218)),
 (HEY,'酷黑莓桑(首创)','植物茶/鲜果茶',1850,200,'heytea-3.png',(288,1340,603,1655)),
 (HEY,'热香草籽波波牛乳茶','热饮推荐',2250,14,'heytea-2.png',(288,708,603,1023)),
 (HEY,'热香草籽波波浓巧','热饮推荐',2450,6,'heytea-2.png',(288,1064,603,1379)),
 (HEY,'热半融生巧','热饮推荐',2450,3,'heytea-2.png',(288,1421,603,1736)),
 (HEY,'热手打米糯糯·牛乳茶','热饮推荐',2450,100,'heytea-2.png',(288,1778,603,2093)),
 (HEY,'热雪域·牦牛乳怡安莫','热饮推荐',2050,64,'heytea-2.png',(288,2136,603,2451)),
 (HEY,'去火*纤体瓶(首创)','植物茶/鲜果茶',1750,100,'heytea-3.png',(288,628,603,943)),
 (HEY,'羽衣纤体瓶(首创)','植物茶/鲜果茶',1750,86,'heytea-3.png',(288,985,603,1300)),
 (HEY,'生打椰拉面','植物茶/鲜果茶',1650,56,'heytea-3.png',(288,1698,603,2013)),
 (HEY,'芒椰糯米饭','植物茶/鲜果茶',1850,55,'heytea-3.png',(288,2055,603,2370)),
 (LAO,'超值工作餐随心配','一人餐/随心配',2780,400,'laoxiangji-1.png',(288,627,603,880)),
 (LAO,'招牌菜随心配','一人餐/随心配',3580,400,'laoxiangji-1.png',(288,985,603,1238)),
 (LAO,'元气满满随心配','一人餐/随心配',3180,100,'laoxiangji-1.png',(288,1341,603,1594)),
 (LAO,'招牌鸡汤套餐随心配','一人餐/随心配',4080,200,'laoxiangji-1.png',(288,1698,603,1951)),
 (LAO,'新品鸡汤套餐随心配','一人餐/随心配',3680,76,'laoxiangji-1.png',(288,2055,603,2308)),
 (LAO,'暖冬轻享单人餐','健康餐',3800,24,'laoxiangji-2.png',(288,627,603,880)),
 (LAO,'冠军推荐套餐','健康餐',3800,29,'laoxiangji-2.png',(288,985,603,1238)),
 (LAO,'暖冬双人分享套餐','健康餐',5600,21,'laoxiangji-2.png',(288,1341,603,1594)),
 (LAO,'双人欢享套餐','多人餐/随心配',5400,46,'laoxiangji-2.png',(288,1800,603,2053)),
 (LAO,'红油过瘾冒菜(不含米饭)','冒菜套餐',3400,100,'laoxiangji-3.png',(288,627,603,880)),
 (LAO,'鸡汤清爽冒菜(不含米饭)','冒菜套餐',3400,100,'laoxiangji-3.png',(288,985,603,1238)),
 (LAO,'冒菜主食随心配','冒菜套餐',3600,100,'laoxiangji-3.png',(288,1341,603,1594)),
 (LAO,'冒菜饮料随心配','冒菜套餐',4090,6,'laoxiangji-3.png',(288,1698,603,1951)),
 (LAO,'小炒鸡丁拌面','鲜香拌面',2400,36,'laoxiangji-3.png',(288,2160,603,2413)),
]

def ident(kind,name):
    return str(uuid.uuid5(uuid.NAMESPACE_URL,'wte-meituan-preview:'+kind+':'+name))

def image_url(filename,bounds):
    p=SOURCE/filename
    with Image.open(p) as img: w,h=img.size
    x1,y1,x2,y2=bounds
    assert 0<=x1<x2<=w and 0<=y1<y2<=h,(filename,bounds,w,h)
    embedded=base64.b64encode(p.read_bytes()).decode('ascii')
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x1} {y1} {x2-x1} {y2-y1}"><image href="data:image/png;base64,{embedded}" x="0" y="0" width="{w}" height="{h}"/></svg>'
    ASSETS.mkdir(parents=True,exist_ok=True)
    target=ASSETS/(hashlib.sha256(svg.encode()).hexdigest()[:24]+'.svg')
    if not target.exists(): target.write_text(svg,encoding='utf-8')
    return '/food/meituan-integrated/'+target.name

def apply(con: sqlite3.Connection):
    assert len(ITEMS)==28 and len({(r[0],r[1]) for r in ITEMS})==28
    shops={}
    for name in (HEY,LAO):
        rows=con.execute('select s.id,l.id from shops s join shop_listings l on l.shop_id=s.id and l.platform_code=? where s.name=?',('MEITUAN',name)).fetchall()
        assert len(rows)==1,(name,rows)
        shops[name]=rows[0]
    inserted=updated=0
    for shop,name,category,price,sales,filename,bounds in ITEMS:
        shopid,listingid=shops[shop]; image=image_url(filename,bounds)
        existing=con.execute('select id from dishes where shop_id=? and name=?',(shopid,name)).fetchall()
        assert len(existing)<=1,(shop,name)
        if existing:
            did=existing[0][0]; updated+=1
            con.execute('update dishes set category=?,image_url=?,updated_at=CURRENT_TIMESTAMP where id=?',(category,image,did))
        else:
            did=ident('dish',shop+':'+name); inserted+=1
            con.execute('insert into dishes(id,shop_id,name,image_url,category,portion,created_at,updated_at) values(?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',(did,shopid,name,image,category,'REGULAR'))
        rows=con.execute('select id from dish_listings where dish_id=? and shop_listing_id=?',(did,listingid)).fetchall()
        assert len(rows)<=1
        if rows:
            con.execute('update dish_listings set availability=?,price_cents=?,sales_count=?,updated_at=CURRENT_TIMESTAMP where id=?',('AVAILABLE',price,sales,rows[0][0]))
        else:
            dlid=ident('dish-listing',shop+':'+name)
            con.execute('insert into dish_listings(id,dish_id,shop_id,shop_listing_id,availability,price_cents,packaging_fee_cents,discount_cents,sales_count,created_at,updated_at) values(?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',(dlid,did,shopid,listingid,'AVAILABLE',price,0,0,sales))
    # The user explicitly asked to treat all 老乡鸡 items as available in this preview.
    con.execute('update dish_listings set availability=?,updated_at=CURRENT_TIMESTAMP where shop_id=?',('AVAILABLE',shops[LAO][0]))
    return inserted,updated
