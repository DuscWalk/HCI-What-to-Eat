/** Fictional local demo recipes with explicit taste and ingredient/avoid labels.
 * Tags describe these invented recipes, not ingredients inferred from names or photos.
 * Imported only by the explicit demo seed command; [] is an intentionally known empty tag list. */
export type DemoDish = { category?: string; id: string; name: string; price: number; sales: number; image: string; tasteTags: string[]; allergenTags: string[]; tag?: string };
export type DemoShop = { id: string; name: string; subtitle: string; category: string; rating: number; sales: number; negativeReviewRatePermille: number | null; distance: number; eta: number; image: string; tags: string[]; dishes: DemoDish[] };
const photo = (name: string) => `/food/${name}.jpg`;
export const demoShops: DemoShop[] = [
  { id: 'rice', name: '小满食堂', subtitle: '认真做饭，好好吃饭', category: '家常炒菜', rating: 4.9, sales: 2386, negativeReviewRatePermille: 22, distance: 680, eta: 25, image: photo('rice'), tags: ['现炒现做', '一人食友好'], dishes: [
    { id: 'rice-1', name: '招牌鲜蔬炒饭', price: 19.9, sales: 826, image: photo('rice'), tasteTags: ['家常'], allergenTags: ['葱蒜', '鸡蛋'], tag: '招牌' },
    { id: 'rice-2', name: '田园鸡肉饭', price: 24, sales: 512, image: photo('chicken'), tasteTags: ['清淡', '健康'], allergenTags: ['葱蒜'] },
    { id: 'rice-3', name: '香辣鸡肉盖饭', price: 23, sales: 361, image: photo('rice'), tasteTags: ['香辣', '重口'], allergenTags: ['辣椒', '葱蒜', '香菜'] },
  ] },
  { id: 'noodles', name: '一碗好面', subtitle: '一碗热乎，刚刚好', category: '粉面饺子', rating: 4.8, sales: 1860, negativeReviewRatePermille: 28, distance: 920, eta: 28, image: photo('noodles'), tags: ['手作好面', '热汤暖胃'], dishes: [
    { id: 'noodles-1', name: '招牌豚骨汤面', price: 26, sales: 682, image: photo('noodles'), tasteTags: ['家常'], allergenTags: ['葱蒜', '小麦', '猪肉'], tag: '人气' },
    { id: 'noodles-2', name: '清汤时蔬面', price: 18, sales: 315, image: photo('noodles'), tasteTags: ['清淡'], allergenTags: ['小麦'] },
    { id: 'noodles-3', name: '香辣拌面', price: 22, sales: 428, image: photo('noodles'), tasteTags: ['香辣', '重口'], allergenTags: ['辣椒', '葱蒜', '小麦', '花生'] },
  ] },
  { id: 'salad', name: '青禾轻食', subtitle: '新鲜一点，轻盈一点', category: '轻食沙拉', rating: 4.9, sales: 1288, negativeReviewRatePermille: 18, distance: 1100, eta: 30, image: photo('salad'), tags: ['新鲜现拌', '清爽不将就'], dishes: [
    { id: 'salad-1', name: '缤纷田园沙拉', price: 25, sales: 572, image: photo('salad'), tasteTags: ['清淡', '健康'], allergenTags: [], tag: '推荐' },
    { id: 'salad-2', name: '谷物鸡肉能量碗', price: 29, sales: 468, image: photo('chicken'), tasteTags: ['清淡', '健康'], allergenTags: ['葱蒜'] },
    { id: 'salad-3', name: '牛油果三明治', price: 22, sales: 246, image: photo('sandwich'), tasteTags: ['家常', '健康'], allergenTags: ['小麦', '鸡蛋'] },
  ] },
  { id: 'burger', name: '汉堡研究所', subtitle: '把快乐夹进面包里', category: '汉堡披萨', rating: 4.7, sales: 3250, negativeReviewRatePermille: 45, distance: 1300, eta: 32, image: photo('burger'), tags: ['手打肉饼', '现点现做'], dishes: [
    { id: 'burger-1', name: '经典芝士牛肉堡', price: 28, sales: 1380, image: photo('burger'), tasteTags: ['家常', '重口'], allergenTags: ['牛羊肉', '乳制品', '小麦', '鸡蛋', '葱蒜'], tag: '招牌' },
    { id: 'burger-2', name: '香辣双层牛肉堡', price: 32, sales: 860, image: photo('burger'), tasteTags: ['香辣', '重口'], allergenTags: ['牛羊肉', '辣椒', '小麦', '鸡蛋', '葱蒜'] },
    { id: 'burger-3', name: '鸡肉三明治', price: 21, sales: 426, image: photo('sandwich'), tasteTags: ['家常'], allergenTags: ['小麦', '鸡蛋', '葱蒜'] },
  ] },
  { id: 'chicken', name: '谷里小厨', subtitle: '熟悉的味道，今天也想吃', category: '家常炒菜', rating: 4.8, sales: 2106, negativeReviewRatePermille: 26, distance: 850, eta: 26, image: photo('chicken'), tags: ['家常好味', '搭配丰富'], dishes: [
    { id: 'chicken-1', category: '招牌盖饭', name: '香烤鸡肉时蔬饭', price: 24, sales: 780, image: photo('chicken'), tasteTags: ['家常'], allergenTags: ['葱蒜'], tag: '人气' },
    { id: 'chicken-2', category: '轻食沙拉', name: '清爽蔬菜碗', price: 20, sales: 348, image: photo('salad'), tasteTags: ['清淡', '健康'], allergenTags: [] },
    { id: 'chicken-3', category: '现炒主食', name: '鲜蔬炒饭', price: 18.8, sales: 511, image: photo('rice'), tasteTags: ['家常'], allergenTags: ['鸡蛋', '葱蒜'] },
    { id: 'chicken-4', category: '招牌盖饭', name: '葱油鸡腿饭', price: 19, sales: 642, image: photo('chicken'), tasteTags: ['家常'], allergenTags: ['葱蒜', '大豆'] },
    { id: 'chicken-5', category: '招牌盖饭', name: '黑椒牛肉饭', price: 25, sales: 432, image: photo('rice'), tasteTags: ['重口'], allergenTags: ['牛羊肉', '葱蒜'] },
    { id: 'chicken-6', category: '现炒主食', name: '蛋炒饭', price: 14, sales: 384, image: photo('rice'), tasteTags: ['家常'], allergenTags: ['鸡蛋', '葱蒜'] },
    { id: 'chicken-7', category: '现炒主食', name: '香辣鸡肉炒面', price: 18, sales: 260, image: photo('noodles'), tasteTags: ['香辣'], allergenTags: ['辣椒', '小麦', '葱蒜'] },
    { id: 'chicken-8', category: '轻食沙拉', name: '嫩鸡藜麦沙拉', price: 21, sales: 238, image: photo('salad'), tasteTags: ['清淡', '健康'], allergenTags: [] },
    { id: 'chicken-9', category: '轻食沙拉', name: '牛肉蔬菜碗', price: 24, sales: 186, image: photo('salad'), tasteTags: ['健康'], allergenTags: ['牛羊肉'] },
    { id: 'chicken-10', category: '汤面拌面', name: '番茄鸡蛋面', price: 15, sales: 305, image: photo('noodles'), tasteTags: ['家常'], allergenTags: ['鸡蛋', '小麦'] },
    { id: 'chicken-11', category: '汤面拌面', name: '酸辣凉面', price: 14, sales: 273, image: photo('noodles'), tasteTags: ['酸辣'], allergenTags: ['辣椒', '小麦', '花生'] },
    { id: 'chicken-12', category: '汤面拌面', name: '清汤鸡丝面', price: 16, sales: 170, image: photo('noodles'), tasteTags: ['清淡'], allergenTags: ['小麦'] },
    { id: 'chicken-13', category: '小食加餐', name: '香烤鸡翅', price: 10, sales: 201, image: photo('chicken'), tasteTags: ['香辣'], allergenTags: ['辣椒'] },
    { id: 'chicken-14', category: '小食加餐', name: '时蔬小份', price: 6, sales: 143, image: photo('salad'), tasteTags: ['清淡'], allergenTags: [] },
    { id: 'chicken-15', category: '小食加餐', name: '鸡蛋三明治', price: 9, sales: 98, image: photo('sandwich'), tasteTags: ['家常'], allergenTags: ['鸡蛋', '小麦'] },
    { id: 'chicken-16', category: '饮品甜点', name: '冰美式', price: 9, sales: 195, image: photo('coffee'), tasteTags: ['家常'], allergenTags: [] },
    { id: 'chicken-17', category: '饮品甜点', name: '鲜果酸奶杯', price: 12, sales: 133, image: photo('dessert'), tasteTags: ['甜口'], allergenTags: ['乳制品'] },
    { id: 'chicken-18', category: '饮品甜点', name: '燕麦拿铁', price: 13, sales: 102, image: photo('coffee'), tasteTags: ['甜口'], allergenTags: ['燕麦'] },
  ] },
  { id: 'dessert', name: '半糖日记', subtitle: '给今天加一点甜', category: '甜品饮品', rating: 4.8, sales: 1680, negativeReviewRatePermille: 32, distance: 720, eta: 22, image: photo('dessert'), tags: ['下午茶时光', '手作甜品'], dishes: [
    { id: 'dessert-1', name: '莓果酸奶杯', price: 16, sales: 625, image: photo('dessert'), tasteTags: ['清淡', '甜口'], allergenTags: ['乳制品'], tag: '招牌' },
    { id: 'dessert-2', name: '双莓甜心碗', price: 22, sales: 348, image: photo('dessert'), tasteTags: ['家常', '甜口'], allergenTags: ['乳制品'] },
    { id: 'dessert-3', name: '田园水果沙拉', price: 19, sales: 286, image: photo('salad'), tasteTags: ['清淡', '甜口'], allergenTags: [] },
  ] },
  { id: 'pizza', name: '窑边披萨', subtitle: '趁热分享一份好心情', category: '汉堡披萨', rating: 4.6, sales: 980, negativeReviewRatePermille: 55, distance: 1800, eta: 38, image: photo('pizza'), tags: ['手工饼底', '浓郁芝士'], dishes: [
    { id: 'pizza-1', name: '经典番茄芝士披萨', price: 36, sales: 422, image: photo('pizza'), tasteTags: ['家常', '重口'], allergenTags: ['乳制品', '小麦'], tag: '招牌' },
    { id: 'pizza-2', name: '香辣风味披萨', price: 39, sales: 248, image: photo('pizza'), tasteTags: ['香辣', '重口'], allergenTags: ['乳制品', '小麦', '辣椒', '葱蒜'] },
    { id: 'pizza-3', name: '清新蔬菜披萨', price: 32, sales: 186, image: photo('pizza'), tasteTags: ['清淡'], allergenTags: ['乳制品', '小麦'] },
  ] },
  { id: 'sandwich', name: '麦间三明治', subtitle: '简单食材，满满心意', category: '轻食沙拉', rating: 4.7, sales: 1160, negativeReviewRatePermille: 35, distance: 1500, eta: 34, image: photo('sandwich'), tags: ['新鲜烘焙', '轻松一餐'], dishes: [
    { id: 'sandwich-1', name: '招牌鲜蔬三明治', price: 23, sales: 438, image: photo('sandwich'), tasteTags: ['清淡', '健康'], allergenTags: ['小麦', '鸡蛋'], tag: '推荐' },
    { id: 'sandwich-2', name: '鸡肉能量三明治', price: 27, sales: 362, image: photo('sandwich'), tasteTags: ['家常'], allergenTags: ['小麦', '鸡蛋', '葱蒜'] },
    { id: 'sandwich-3', name: '田园轻食沙拉', price: 25, sales: 244, image: photo('salad'), tasteTags: ['清淡', '健康'], allergenTags: [] },
  ] },
  { id: 'coffee', name: '茶间咖啡', subtitle: '一杯香气，陪你慢慢选', category: '奶茶咖啡', rating: 4.8, sales: 1586, negativeReviewRatePermille: 20, distance: 560, eta: 20, image: photo('coffee'), tags: ['现磨咖啡', '午后小憩'], dishes: [
    { id: 'coffee-1', name: '经典拿铁', price: 18, sales: 628, image: photo('coffee'), tasteTags: ['家常'], allergenTags: ['乳制品'], tag: '招牌' },
    { id: 'coffee-2', name: '茉莉鲜奶茶', price: 16, sales: 482, image: photo('coffee'), tasteTags: ['清淡', '甜口'], allergenTags: ['乳制品'] },
    { id: 'coffee-3', name: '冰美式', price: 14, sales: 396, image: photo('coffee'), tasteTags: ['家常'], allergenTags: [] },
  ] },
  { id: 'quick-rice', name: '米香便当', subtitle: '', category: '米饭快餐', rating: 4.7, sales: 1760, negativeReviewRatePermille: 30, distance: 490, eta: 21, image: photo('rice'), tags: [], dishes: [
    { id: 'quick-rice-1', name: '照烧鸡腿便当', price: 22, sales: 620, image: photo('chicken'), tasteTags: ['家常', '甜口'], allergenTags: ['葱蒜', '大豆'] },
    { id: 'quick-rice-2', name: '清蒸时蔬饭', price: 16, sales: 330, image: photo('rice'), tasteTags: ['清淡', '健康'], allergenTags: [] },
    { id: 'quick-rice-3', name: '香辣鸡丁便当', price: 20, sales: 510, image: photo('chicken'), tasteTags: ['香辣', '重口'], allergenTags: ['辣椒', '葱蒜'] },
  ] },
  { id: 'hotpot', name: '小巷麻辣烫', subtitle: '', category: '麻辣烫冒菜', rating: 4.8, sales: 2600, negativeReviewRatePermille: 25, distance: 760, eta: 24, image: photo('noodles'), tags: [], dishes: [
    { id: 'hotpot-1', name: '香辣麻辣烫套餐', price: 25, sales: 1180, image: photo('noodles'), tasteTags: ['香辣', '重口'], allergenTags: ['辣椒', '葱蒜', '香菜', '海鲜'] },
    { id: 'hotpot-2', name: '番茄时蔬冒菜', price: 23, sales: 560, image: photo('rice'), tasteTags: ['家常', '酸辣'], allergenTags: ['辣椒', '葱蒜'] },
    { id: 'hotpot-3', name: '菌菇清汤麻辣烫', price: 19, sales: 430, image: photo('noodles'), tasteTags: ['清淡'], allergenTags: ['大豆', '小麦'] },
  ] },
  { id: 'grill', name: '炭香小铺', subtitle: '', category: '烧烤炸串', rating: 4.6, sales: 1420, negativeReviewRatePermille: 48, distance: 980, eta: 31, image: photo('chicken'), tags: [], dishes: [
    { id: 'grill-1', name: '香辣鸡翅双拼', price: 26, sales: 590, image: photo('chicken'), tasteTags: ['香辣', '重口'], allergenTags: ['辣椒', '葱蒜'] },
    { id: 'grill-2', name: '香烤鸡肉串套餐', price: 24, sales: 470, image: photo('chicken'), tasteTags: ['家常'], allergenTags: ['葱蒜'] },
    { id: 'grill-3', name: '烤时蔬拼盘', price: 17, sales: 260, image: photo('salad'), tasteTags: ['清淡', '健康'], allergenTags: [] },
  ] },
  { id: 'japanese', name: '晴日和食', subtitle: '', category: '日韩料理', rating: 4.9, sales: 1320, negativeReviewRatePermille: 15, distance: 1250, eta: 29, image: photo('rice'), tags: [], dishes: [
    { id: 'japanese-1', name: '日式鸡肉丼饭', price: 28, sales: 480, image: photo('chicken'), tasteTags: ['家常'], allergenTags: ['大豆', '葱蒜'] },
    { id: 'japanese-2', name: '清汤乌冬面', price: 24, sales: 360, image: photo('noodles'), tasteTags: ['清淡'], allergenTags: ['小麦', '海鲜'] },
    { id: 'japanese-3', name: '韩式香辣拌饭', price: 27, sales: 410, image: photo('rice'), tasteTags: ['香辣', '酸辣'], allergenTags: ['辣椒', '葱蒜', '香菜'] },
  ] },
  { id: 'alley', name: '陶谷新村·小炒盖饭', subtitle: '', category: '米饭快餐', rating: 4.7, sales: 1648, negativeReviewRatePermille: 29, distance: 540, eta: 19, image: photo('rice'), tags: ['学生套餐', '可加饭'], dishes: [
    { id: 'alley-1', name: '番茄鸡蛋盖饭', price: 12.5, sales: 610, image: photo('rice'), tasteTags: ['家常'], allergenTags: ['鸡蛋'] },
    { id: 'alley-2', name: '葱油鸡腿饭', price: 16, sales: 534, image: photo('chicken'), tasteTags: ['家常'], allergenTags: ['葱蒜', '大豆'] },
    { id: 'alley-3', name: '酸辣土豆丝饭', price: 11, sales: 327, image: photo('salad'), tasteTags: ['酸辣'], allergenTags: ['辣椒', '葱蒜'] },
  ] },
  { id: 'duck', name: '金陵鸭血粉丝汤', subtitle: '', category: '粉面饺子', rating: 4.8, sales: 2415, negativeReviewRatePermille: 20, distance: 880, eta: 24, image: photo('noodles'), tags: ['鸭汤现煮'], dishes: [
    { id: 'duck-1', name: '鸭血粉丝汤', price: 15, sales: 1021, image: photo('noodles'), tasteTags: ['清淡'], allergenTags: ['香菜', '葱蒜'] },
    { id: 'duck-2', name: '盐水鸭饭', price: 22, sales: 647, image: photo('rice'), tasteTags: ['家常'], allergenTags: ['葱蒜'] },
    { id: 'duck-3', name: '香辣鸭腿粉', price: 21, sales: 365, image: photo('chicken'), tasteTags: ['香辣'], allergenTags: ['辣椒', '葱蒜'] },
  ] },
  { id: 'brunch', name: '北园早餐铺', subtitle: '', category: '米饭快餐', rating: 4.5, sales: 975, negativeReviewRatePermille: 44, distance: 625, eta: 18, image: photo('sandwich'), tags: ['早餐', '现做'], dishes: [
    { id: 'brunch-1', name: '鸡蛋三明治', price: 9, sales: 421, image: photo('sandwich'), tasteTags: ['清淡'], allergenTags: ['鸡蛋', '小麦'] },
    { id: 'brunch-2', name: '紫米饭团', price: 8, sales: 257, image: photo('rice'), tasteTags: ['家常'], allergenTags: [] },
    { id: 'brunch-3', name: '冰豆浆', price: 5, sales: 235, image: photo('coffee'), tasteTags: ['甜口'], allergenTags: ['大豆'] },
  ] },
  { id: 'korean', name: '汉口路石锅拌饭', subtitle: '', category: '日韩料理', rating: 4.6, sales: 1140, negativeReviewRatePermille: 36, distance: 1400, eta: 33, image: photo('rice'), tags: ['酱料分装'], dishes: [
    { id: 'korean-1', name: '石锅牛肉拌饭', price: 26, sales: 487, image: photo('rice'), tasteTags: ['香辣'], allergenTags: ['辣椒', '牛羊肉', '鸡蛋'] },
    { id: 'korean-2', name: '韩式炸鸡', price: 28, sales: 344, image: photo('chicken'), tasteTags: ['甜口'], allergenTags: ['小麦', '大豆'] },
    { id: 'korean-3', name: '蔬菜冷面', price: 19, sales: 227, image: photo('noodles'), tasteTags: ['酸辣'], allergenTags: ['小麦', '辣椒'] },
  ] },
  { id: 'bakery', name: '鼓楼巷口咖啡', subtitle: '', category: '奶茶咖啡', rating: 4.9, sales: 526, negativeReviewRatePermille: 13, distance: 1070, eta: 27, image: photo('coffee'), tags: ['咖啡配简餐'], dishes: [
    { id: 'bakery-1', name: '燕麦拿铁', price: 18, sales: 220, image: photo('coffee'), tasteTags: ['家常'], allergenTags: ['燕麦'] },
    { id: 'bakery-2', name: '巴斯克蛋糕', price: 23, sales: 147, image: photo('dessert'), tasteTags: ['甜口'], allergenTags: ['乳制品', '鸡蛋'] },
    { id: 'bakery-3', name: '火腿芝士吐司', price: 15, sales: 118, image: photo('sandwich'), tasteTags: ['家常'], allergenTags: ['小麦', '乳制品'] },
  ] },
];
