"""Transcription of three stores from user-supplied screenshots."""
import base64, hashlib, pathlib, sqlite3, uuid
from PIL import Image

ROOT=pathlib.Path(__file__).resolve().parents[1]
SOURCE=ROOT.parents[1]/'meituan-menu-lab/整合数据/新增三店截图'
ASSETS=ROOT/'frontend/public/food/meituan-integrated'
MI='米村拌饭(金鹰珠江路店)'
LU='瑞幸咖啡(鼓楼大润发店)'
SA='沙拉拉轻食(中式拌饭·张府园店)'
# name, categories, rating x10, monthly sales lower bound, distance (m),
# ETA minutes, delivery fee (fen), availability at screenshot, logo image.
SHOPS=[
 (MI,'米饭快餐',46,2000,536,15,200,'AVAILABLE','micun-shop.png',(30,50,180,200)),
 (LU,'奶茶咖啡、甜品饮品',47,900,834,30,0,'AVAILABLE','luckin-shop.png',(30,66,180,175)),
 (SA,'轻食沙拉',49,2000,3100,45,0,'AVAILABLE','salad-shop.png',(30,53,180,203)),
]
# shop, name, section, price in fen, monthly sales lower bound, source, image box.
ITEMS=[
 (MI,'烤牛肉石锅拌饭','非遗石锅拌饭',2790,300,'micun-1.png',(288,748,603,1063)),
 (MI,'照烧鸡腿肉石锅拌饭','非遗石锅拌饭',2190,300,'micun-1.png',(288,1105,603,1420)),
 (MI,'嘎嘎香肉末石锅拌饭','非遗石锅拌饭',2190,100,'micun-1.png',(288,1462,603,1777)),
 (MI,'煎蛋时蔬石锅拌饭','非遗石锅拌饭',1590,92,'micun-1.png',(288,1819,603,2134)),
 (MI,'照烧鸡腿肉咖喱饭','咖喱饭系列',2190,100,'micun-2.png',(288,759,603,1074)),
 (MI,'牛肉咖喱饭','咖喱饭系列',2790,46,'micun-2.png',(288,1117,603,1432)),
 (MI,'照烧鸡腿肉拌饭','金碗拌饭',1990,400,'micun-2.png',(288,1575,603,1890)),
 (MI,'烤牛肉拌饭','金碗拌饭',2590,100,'micun-2.png',(288,1933,603,2248)),
 (MI,'金枪鱼拌饭','金碗拌饭',1990,100,'micun-2.png',(288,2290,603,2555)),
 (MI,'肉末茄子煲','石板菜',2090,94,'micun-3.png',(288,753,603,1068)),
 (MI,'咕嘟嘟黑鸭煲','石板菜',2890,46,'micun-3.png',(288,1110,603,1425)),
 (MI,'经典三杯鸡','石板菜',2890,100,'micun-3.png',(288,1467,603,1782)),
 (MI,'香辣鱿鱼','石板菜',3390,100,'micun-3.png',(288,1825,603,2140)),
 (MI,'石板肉酱豆腐','石板菜',1990,85,'micun-3.png',(288,2182,603,2497)),
 (LU,'冬至五养木薯炖奶','当季新品',1950,1,'luckin-1.png',(288,522,603,837)),
 (LU,'冬至五养拿铁','当季新品',1550,5,'luckin-1.png',(288,879,603,1194)),
 (LU,'茶会·浓欧蕾','当季新品',1450,4,'luckin-1.png',(288,1235,603,1550)),
 (LU,'茶会·朗姆欧蕾','当季新品',1450,5,'luckin-1.png',(288,1594,603,1909)),
 (LU,'小黄油拿铁(原创)','暖冬热饮',1240,96,'luckin-2.png',(288,522,603,837)),
 (LU,'小黄油美式','暖冬热饮',1240,47,'luckin-2.png',(288,879,603,1194)),
 (LU,'茉莉花香拿铁','暖冬热饮',1240,80,'luckin-2.png',(288,1235,603,1550)),
 (LU,'云南深烘美式','暖冬热饮',1150,38,'luckin-2.png',(288,1594,603,1909)),
 (LU,'99%可可黑巧美式','暖冬热饮',1450,47,'luckin-2.png',(288,1950,603,2265)),
 (LU,'经典泰奶','鲜萃奶茶',1150,4,'luckin-3.png',(288,522,603,837)),
 (LU,'鲜萃轻轻茉莉','鲜萃奶茶',1600,17,'luckin-3.png',(288,879,603,1194)),
 (LU,'咸法酪泰奶','鲜萃奶茶',1200,2,'luckin-3.png',(288,1235,603,1550)),
 (LU,'紫葡萄茉莉冰奶','鲜萃奶茶',1150,1,'luckin-3.png',(288,1594,603,1909)),
 (LU,'小苹果茉莉冰奶','鲜萃奶茶',1230,19,'luckin-3.png',(288,1950,603,2265)),
 (SA,'黄金菠萝鸡腿肉拌饭','拌饭 Mixed',1580,100,'salad-1.png',(288,685,603,1000)),
 (SA,'“烩”味无穷｜牛肉拌饭','拌饭 Mixed',1880,67,'salad-1.png',(288,1042,603,1357)),
 (SA,'盐葱青花鱼烤蔬拌饭','拌饭 Mixed',1980,20,'salad-1.png',(288,1399,603,1714)),
 (SA,'【超级能量碗】醇香牛肉+香煎鸡胸烤蔬碗','招牌 Special',1880,200,'salad-1.png',(288,1978,603,2293)),
 (SA,'牛犇犇烤蔬碗','烤蔬碗 Bowl',1880,34,'salad-2.png',(288,627,603,942)),
 (SA,'“战斧”炙烤手枪腿烤蔬碗','烤蔬碗 Bowl',2080,61,'salad-2.png',(288,985,603,1300)),
 (SA,'谷饲慢煎鸡腿肉烤蔬碗-Naturalize','烤蔬碗 Bowl',1680,70,'salad-2.png',(288,1341,603,1656)),
 (SA,'【随心选】肉酱意面','意面 Pasta',1580,44,'salad-2.png',(288,2010,603,2325)),
 (SA,'冬季暖食鲜蔬汤锅(肉肉自选)','套餐 Set meal',2180,15,'salad-3.png',(288,627,603,942)),
 (SA,'香煎鸡胸肉沙拉-Classics','沙拉 Salad',1880,59,'salad-3.png',(288,1134,603,1449)),
 (SA,'【低脂高蛋白】精选牛肉沙拉','沙拉 Salad',1880,42,'salad-3.png',(288,1541,603,1856)),
 (SA,'轻享嫩煎鸡胸全麦三明治','三明治 Sando',1680,37,'salad-3.png',(288,2047,603,2362)),
]
def ident(kind,name): return str(uuid.uuid5(uuid.NAMESPACE_URL,'wte-meituan-preview:'+kind+':'+name))
def image_url(filename,bounds):
    source=SOURCE/filename
    with Image.open(source) as im: w,h=im.size
    x1,y1,x2,y2=bounds
    assert 0<=x1<x2<=w and 0<=y1<y2<=h,(filename,bounds,w,h)
    embedded=base64.b64encode(source.read_bytes()).decode('ascii')
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x1} {y1} {x2-x1} {y2-y1}"><image href="data:image/png;base64,{embedded}" x="0" y="0" width="{w}" height="{h}"/></svg>'
    ASSETS.mkdir(parents=True,exist_ok=True); target=ASSETS/(hashlib.sha256(svg.encode()).hexdigest()[:24]+'.svg')
    if not target.exists(): target.write_text(svg,encoding='utf-8')
    return '/food/meituan-integrated/'+target.name
def apply(con:sqlite3.Connection):
    assert len(ITEMS)==40 and len({(r[0],r[1]) for r in ITEMS})==40
    for name,category,rating,sales,distance,eta,fee,status,filename,bounds in SHOPS:
        assert con.execute('select count(*) from shops where name=?',(name,)).fetchone()[0]==0,name
        sid=ident('shop',name); lid=ident('listing',name)
        con.execute('insert into shops(id,name,image_url,category,distance_meters,created_at,updated_at) values(?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',(sid,name,image_url(filename,bounds),category,distance))
        con.execute('insert into shop_listings(id,shop_id,platform_code,availability,eta_minutes,delivery_fee_cents,rating_tenths,sales_count,negative_review_rate_permille,created_at,updated_at) values(?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',(lid,sid,'MEITUAN',status,eta,fee,rating,sales,None))
    for shop,name,category,price,sales,filename,bounds in ITEMS:
        sid=ident('shop',shop);lid=ident('listing',shop);did=ident('dish',shop+':'+name);dlid=ident('dish-listing',shop+':'+name)
        con.execute('insert into dishes(id,shop_id,name,image_url,category,portion,created_at,updated_at) values(?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',(did,sid,name,image_url(filename,bounds),category,'REGULAR'))
        con.execute('insert into dish_listings(id,dish_id,shop_id,shop_listing_id,availability,price_cents,packaging_fee_cents,discount_cents,sales_count,created_at,updated_at) values(?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',(dlid,did,sid,lid,'AVAILABLE',price,0,0,sales))
    return len(SHOPS),len(ITEMS)
