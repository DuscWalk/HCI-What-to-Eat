/**
 * Promotion and add-on dishes should stay available in the menu and candidate
 * list, but should not be used as standalone "help me choose" results.
 * Cheap ordinary sides remain eligible; price alone is not a reliable signal.
 */
export function randomEligibility(name: string, priceCents: number | null): boolean {
  if (priceCents !== null && priceCents <= 0) return false;
  const normalized = name.normalize('NFKC').replace(/\s+/g, '');
  return !(
    /收藏(?:礼|福利)/.test(normalized)
    || /点击上方.*收藏.*特价/.test(normalized)
    || /随机/.test(normalized)
    || /^【加量】/.test(normalized)
    || /加(?:1|一|2|二|3|三)(?:份|个)/.test(normalized)
    || /单点不送/.test(normalized)
    || /必点单品/.test(normalized)
  );
}

// Drink shops can recommend standalone drinks. Meals with drinks remain eligible everywhere.
export function allowsDrinkRecommendation(shopCategory: string | null, name: string, category: string | null): boolean {
  if (shopCategory?.split('、').some(tag => ['奶茶咖啡', '奶茶', '咖啡', '甜品饮品'].includes(tag.trim()))) return true;
  const dish = name.normalize('NFKC').replace(/\s+/g, '');
  if (/套餐|单人餐|冒菜饮料随心配|拌饭|汉堡|三明治|黄焖鸡/.test(dish)) return true;
  if (/^(饮品|饮料|酒水)(Drink)?$/i.test(category?.replace(/\s+/g, '') ?? '')) return false;
  // Drinks also occur under 折扣, 公告, 门店福利 and mixed snack categories.
  return !/气泡水|可乐|雪碧|七喜|7喜|芬达|矿泉水|纯净水|柠檬水|果汁|咖啡|欧蕾|冰奶|泰奶|美式$|拿铁|奶茶|乳茶|绿茶|红茶|冰茶|果茶|乌龙茶|杨枝甘露|糖水$|南瓜露|柚子饮|豆浆|酸梅汤|牛奶$/.test(dish);
}
