/** Legacy visual fixtures used by component tests only. The live page reads the backend. */
export type PreviewDish = { id: string; name: string; price: number; sales: number; image: string; taste: '家常' | '清淡' | '香辣'; tag?: string };
export type PreviewShop = { id: string; name: string; subtitle: string; category: string; rating: number; sales: number; negativeReviewRatePermille: number | null; distance: number; eta: number; image: string; tags: string[]; dishes: PreviewDish[] };
const photo = (name: string) => `/food/${name}.jpg`;
export const shops: PreviewShop[] = [
  { id: 'rice', name: '小满食堂', subtitle: '认真做饭，好好吃饭', category: '家常炒菜', rating: 4.9, sales: 2386, negativeReviewRatePermille: 22, distance: 680, eta: 25, image: photo('rice'), tags: ['现炒现做', '一人食友好'], dishes: [
    { id: 'rice-1', name: '招牌鲜蔬炒饭', price: 19.9, sales: 826, image: photo('rice'), taste: '家常', tag: '招牌' },
    { id: 'rice-2', name: '田园鸡肉饭', price: 24, sales: 512, image: photo('chicken'), taste: '清淡' },
    { id: 'rice-3', name: '香辣鸡肉盖饭', price: 23, sales: 361, image: photo('rice'), taste: '香辣' },
  ] },
  { id: 'noodles', name: '一碗好面', subtitle: '一碗热乎，刚刚好', category: '粉面饺子', rating: 4.8, sales: 1860, negativeReviewRatePermille: 28, distance: 920, eta: 28, image: photo('noodles'), tags: ['手作好面', '热汤暖胃'], dishes: [
    { id: 'noodles-1', name: '招牌豚骨汤面', price: 26, sales: 682, image: photo('noodles'), taste: '家常', tag: '人气' },
    { id: 'noodles-2', name: '清汤时蔬面', price: 18, sales: 315, image: photo('noodles'), taste: '清淡' },
    { id: 'noodles-3', name: '香辣拌面', price: 22, sales: 428, image: photo('noodles'), taste: '香辣' },
  ] },
  { id: 'salad', name: '青禾轻食', subtitle: '新鲜一点，轻盈一点', category: '轻食沙拉', rating: 4.9, sales: 1288, negativeReviewRatePermille: 18, distance: 1100, eta: 30, image: photo('salad'), tags: ['新鲜现拌', '清爽不将就'], dishes: [
    { id: 'salad-1', name: '缤纷田园沙拉', price: 25, sales: 572, image: photo('salad'), taste: '清淡', tag: '推荐' },
    { id: 'salad-2', name: '谷物鸡肉能量碗', price: 29, sales: 468, image: photo('chicken'), taste: '清淡' },
    { id: 'salad-3', name: '牛油果三明治', price: 22, sales: 246, image: photo('sandwich'), taste: '家常' },
  ] },
  { id: 'burger', name: '汉堡研究所', subtitle: '把快乐夹进面包里', category: '汉堡披萨', rating: 4.7, sales: 3250, negativeReviewRatePermille: 45, distance: 1300, eta: 32, image: photo('burger'), tags: ['手打肉饼', '现点现做'], dishes: [
    { id: 'burger-1', name: '经典芝士牛肉堡', price: 28, sales: 1380, image: photo('burger'), taste: '家常', tag: '招牌' },
    { id: 'burger-2', name: '香辣双层牛肉堡', price: 32, sales: 860, image: photo('burger'), taste: '香辣' },
    { id: 'burger-3', name: '鸡肉三明治', price: 21, sales: 426, image: photo('sandwich'), taste: '家常' },
  ] },
  { id: 'chicken', name: '谷里小厨', subtitle: '熟悉的味道，今天也想吃', category: '家常炒菜', rating: 4.8, sales: 2106, negativeReviewRatePermille: 26, distance: 850, eta: 26, image: photo('chicken'), tags: ['家常好味', '搭配丰富'], dishes: [
    { id: 'chicken-1', name: '香烤鸡肉时蔬饭', price: 24, sales: 780, image: photo('chicken'), taste: '家常', tag: '人气' },
    { id: 'chicken-2', name: '清爽蔬菜碗', price: 20, sales: 348, image: photo('salad'), taste: '清淡' },
    { id: 'chicken-3', name: '鲜蔬炒饭', price: 18.8, sales: 511, image: photo('rice'), taste: '家常' },
  ] },
  { id: 'dessert', name: '半糖日记', subtitle: '给今天加一点甜', category: '甜品饮品', rating: 4.8, sales: 1680, negativeReviewRatePermille: 32, distance: 720, eta: 22, image: photo('dessert'), tags: ['下午茶时光', '手作甜品'], dishes: [
    { id: 'dessert-1', name: '莓果酸奶杯', price: 16, sales: 625, image: photo('dessert'), taste: '清淡', tag: '招牌' },
    { id: 'dessert-2', name: '双莓甜心碗', price: 22, sales: 348, image: photo('dessert'), taste: '家常' },
    { id: 'dessert-3', name: '田园水果沙拉', price: 19, sales: 286, image: photo('salad'), taste: '清淡' },
  ] },
  { id: 'pizza', name: '窑边披萨', subtitle: '趁热分享一份好心情', category: '汉堡披萨', rating: 4.6, sales: 980, negativeReviewRatePermille: 55, distance: 1800, eta: 38, image: photo('pizza'), tags: ['手工饼底', '浓郁芝士'], dishes: [
    { id: 'pizza-1', name: '经典番茄芝士披萨', price: 36, sales: 422, image: photo('pizza'), taste: '家常', tag: '招牌' },
    { id: 'pizza-2', name: '香辣风味披萨', price: 39, sales: 248, image: photo('pizza'), taste: '香辣' },
    { id: 'pizza-3', name: '清新蔬菜披萨', price: 32, sales: 186, image: photo('pizza'), taste: '清淡' },
  ] },
  { id: 'sandwich', name: '麦间三明治', subtitle: '简单食材，满满心意', category: '轻食沙拉', rating: 4.7, sales: 1160, negativeReviewRatePermille: 35, distance: 1500, eta: 34, image: photo('sandwich'), tags: ['新鲜烘焙', '轻松一餐'], dishes: [
    { id: 'sandwich-1', name: '招牌鲜蔬三明治', price: 23, sales: 438, image: photo('sandwich'), taste: '清淡', tag: '推荐' },
    { id: 'sandwich-2', name: '鸡肉能量三明治', price: 27, sales: 362, image: photo('sandwich'), taste: '家常' },
    { id: 'sandwich-3', name: '田园轻食沙拉', price: 25, sales: 244, image: photo('salad'), taste: '清淡' },
  ] },
  { id: 'coffee', name: '茶间咖啡', subtitle: '一杯香气，陪你慢慢选', category: '奶茶咖啡', rating: 4.8, sales: 1586, negativeReviewRatePermille: 20, distance: 560, eta: 20, image: photo('coffee'), tags: ['现磨咖啡', '午后小憩'], dishes: [
    { id: 'coffee-1', name: '经典拿铁', price: 18, sales: 628, image: photo('coffee'), taste: '家常', tag: '招牌' },
    { id: 'coffee-2', name: '茉莉鲜奶茶', price: 16, sales: 482, image: photo('coffee'), taste: '清淡' },
    { id: 'coffee-3', name: '冰美式', price: 14, sales: 396, image: photo('coffee'), taste: '家常' },
  ] },
];
