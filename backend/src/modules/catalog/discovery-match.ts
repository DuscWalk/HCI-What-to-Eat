const browseCategories = new Map([
  ['奶茶咖啡', /奶茶|咖啡|拿铁|冰美式|热美式|^美式$|卡布奇诺|摩卡|澳白|latte/u],
  ['家常炒菜', /家常菜|炒菜|小炒|川菜|湘菜/u],
  ['米饭快餐', /米饭|盖饭|盖浇饭|炒饭|便当|盒饭|饭团|焗饭|煲仔饭|卤肉饭|快餐/u],
  ['粉面饺子', /粉面|面食|拉面|汤面|拌面|炒面|凉面|米线|米粉|河粉|粉丝|螺蛳粉|酸辣粉|饺子|水饺|锅贴|馄饨|抄手|云吞/u],
  ['轻食沙拉', /轻食|沙拉|色拉|三明治|蔬菜碗|能量碗/u],
  ['汉堡披萨', /汉堡|牛肉堡|鸡肉堡|披萨|比萨|pizza/u],
  ['甜品饮品', /甜品|甜点|饮品|蛋糕|冰淇淋|雪糕|果汁|酸奶杯|布丁|糖水/u],
  ['麻辣烫冒菜', /麻辣烫|冒菜|麻辣香锅/u],
  ['烧烤炸串', /烧烤|烤串|肉串|炸串|烤肉/u],
  ['日韩料理', /日韩料理|日料|日本料理|日式|和食|韩餐|韩国料理|韩式|寿司|刺身|丼饭|乌冬|石锅.{0,8}拌饭/u],
]);

const synonyms = [
  ['披萨', '比萨', 'pizza'],
  ['便当', '盒饭'],
  ['盖饭', '盖浇饭'],
  ['沙拉', '色拉'],
  ['馄饨', '云吞', '抄手'],
  ['日料', '日本料理', '和食'],
  ['韩餐', '韩国料理'],
  ['拿铁', 'latte'],
];

const genericPrefixes = new Set(['招牌', '特色', '经典', '手工', '现做', '麻辣', '酸辣', '香辣', '微辣', '清汤']);
type SearchMatch = { relevance: number; relatedLabel?: string };

function normalize(value: string) {
  return value.normalize('NFKC').trim().toLowerCase();
}

export function matchesBrowseCategory(category: string, ...fields: (string | null)[]) {
  const key = normalize(category);
  const aliases = browseCategories.get(key);
  return fields.some((field) => {
    if (field === null) return false;
    const text = normalize(field);
    return text === key || aliases?.test(text);
  });
}

function strongCategoryMatch(category: string, field: string | null) {
  if (normalize(category) === '轻食沙拉' && field !== null) {
    // 三明治 describes a dish format and is only weak evidence of a light meal.
    return /轻食|沙拉|色拉|蔬菜碗|能量碗/u.test(normalize(field));
  }
  return matchesBrowseCategory(category, field);
}

export function browseDishCategoryRelevance(category: string, name: string, section: string | null, shopCategory: string | null) {
  const nameMatches = strongCategoryMatch(category, name);
  const inheritedLabel = section !== null && shopCategory !== null && normalize(section) === normalize(shopCategory);
  const namePointsElsewhere = inheritedLabel && !nameMatches
    && [...browseCategories.keys()].some(other => other !== normalize(category) && strongCategoryMatch(other, name));
  if (!namePointsElsewhere && strongCategoryMatch(category, section)) return 3;
  if (nameMatches) return 2;
  return Number(matchesBrowseCategory(category, name, namePointsElsewhere ? null : section));
}

export function discoverySearch(query: string) {
  const keyword = normalize(query);
  if (!keyword) return undefined;
  const terms = new Set([keyword]);
  for (const group of synonyms) {
    const alias = group.find((word) => keyword.includes(word));
    if (alias) for (const word of group) terms.add(keyword.replaceAll(alias, word));
  }
  const aliases = [...terms].filter((term) => term !== keyword);
  const characters = [...keyword];
  const prefixes: string[] = [];
  // Require a substantial leading part of a Chinese search term, such as 鸭血 in 鸭血粉丝汤.
  if (/^\p{Script=Han}+$/u.test(keyword)) {
    const minimum = Math.max(2, Math.ceil(characters.length * 0.4));
    for (let length = minimum; length < characters.length; length++) {
      const prefix = characters.slice(0, length).join('');
      if (!genericPrefixes.has(prefix)) prefixes.push(prefix);
    }
  }

  const match = (name: string, category: string | null, tasteTags: string[] = []): SearchMatch => {
    const text = normalize(name);
    if (text === keyword) return { relevance: 4 };
    if (text.includes(keyword)) return { relevance: 3 };
    if (aliases.some((alias) => text.includes(alias))) return { relevance: 2 };
    if (category && [...terms].some((term) => normalize(category).includes(term))) {
      return { relevance: 1, relatedLabel: category };
    }
    const taste = tasteTags.find((tag) => terms.has(normalize(tag)));
    if (taste) return { relevance: 1, relatedLabel: taste };
    if (browseCategories.has(keyword) && matchesBrowseCategory(keyword, name, category)) {
      return { relevance: 1, relatedLabel: keyword };
    }
    return { relevance: 0 };
  };
  return {
    match,
    shopNameTier(name: string) {
      const text = normalize(name);
      if (text === keyword) return 3;
      if (text.includes(keyword)) return 2;
      return Number(prefixes.some((prefix) => text.includes(prefix)));
    },
  };
}
