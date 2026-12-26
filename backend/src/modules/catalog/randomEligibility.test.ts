import { expect, test } from 'vitest';
import { allowsDrinkRecommendation } from './randomEligibility.js';

test.each([
  ['轻食沙拉', '元气森林气泡水', '饮品 Drink', false],
  ['汉堡披萨', '原叶轻乳茶(冷)', '折扣', false],
  ['奶茶咖啡、甜品饮品', '经典泰奶', '鲜萃奶茶', true],
  ['奶茶咖啡、甜品饮品', '生椰拿铁', '暖冬热饮', true],
  ['汉堡披萨', '生椰拿铁', '折扣', false],
  ['奶茶咖啡', '香草籽波波牛乳茶', '饮品', true],
  ['甜品饮品', '冰鲜柠檬水', '饮品', true],
  ['米饭快餐', '小份黄焖鸡+荷包蛋+可乐', '单人套餐', true],
  ['汉堡披萨', '意大利风情肉酱面', '饮品与小食', true],
] as const)('%s / %s', (shop, dish, category, expected) => {
  expect(allowsDrinkRecommendation(shop, dish, category)).toBe(expected);
});
