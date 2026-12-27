export type CouponTier = { thresholdCents: number; discountCents: number };

type ShopCoupons = { MEITUAN: readonly CouponTier[]; ELEME?: readonly CouponTier[] };

const tiers = (...amounts: [thresholdCents: number, discountCents: number][]): CouponTier[] =>
  amounts.map(([thresholdCents, discountCents]) => ({ thresholdCents, discountCents }));

// 以目录分店 ID 对应门槛和优惠金额，单位为分。缺少平台字段表示该分店没有对应报价。
export const shopCoupons: Readonly<Partial<Record<string, ShopCoupons>>> = {
  // Super Model超模厨房（南京新街口店）
  'fc7eed4f-600f-5cff-b1dc-dc73bf7f869f': { MEITUAN: tiers([2000, 700], [2800, 1000], [3800, 1200]), ELEME: tiers([1500, 1000], [3500, 1200], [4500, 1500]) },
  // 必胜客（环亚凯瑟琳店）
  'f2739395-ea27-4aba-8502-94e3a16def48': { MEITUAN: tiers([0, 500]), ELEME: tiers([1500, 1100]) },
  // 杨国福麻辣烫·麻辣拌(丹凤街店)
  '1507e171-07e9-56b3-a88a-190faa6586a6': { MEITUAN: tiers([2100, 1600], [2900, 1900], [3800, 2200]), ELEME: tiers([1500, 1200], [4000, 1900], [5000, 2600]) },
  // 老乡鸡（南京珠江路金鹰国际店）
  'c746cd24-d961-5560-be0f-b7d7ebbc9241': { MEITUAN: tiers([2000, 800], [2800, 1200], [3800, 1400]), ELEME: tiers([1500, 800], [3000, 1000], [4000, 1400]) },
  // 膳当家黄焖鸡(汉口店)
  '451487d1-9ce5-58e2-9334-77fdfaf6973f': { MEITUAN: tiers([2900, 1200], [3900, 1400], [5000, 1700]), ELEME: tiers([1500, 1200], [3000, 1600], [4000, 2000]) },
  // 米村拌饭(金鹰珠江路店)
  '930919c7-b2fb-50a9-81a7-4fc52a39a922': { MEITUAN: tiers(), ELEME: tiers() },
  // 塔斯汀中国汉堡（云南北路店）
  '12032ae7-d4e0-5d24-a49c-c25066342396': { MEITUAN: tiers([2000, 900], [2800, 1200], [3800, 1650]), ELEME: tiers([1500, 1200], [3000, 1600], [4000, 2000]) },
  // 大米先生新鲜现炒(儿童医院店)
  'dd774bf5-b20c-5692-8811-cda9abcd84b8': { MEITUAN: tiers([2000, 1200], [2800, 1500], [3800, 1700]), ELEME: tiers([1500, 1100], [3500, 1800]) },
  // 沙县小吃(中山路店)
  '85b07939-7546-5576-a368-f797e46b7517': { MEITUAN: tiers([2000, 900], [3000, 1400], [3800, 1600]), ELEME: tiers([1500, 1300], [3000, 1700], [4000, 2000]) },
  // 乡村基·川菜小炒（南京新街口店）
  '274af939-1d8a-52e8-9159-9182658bda52': { MEITUAN: tiers([2000, 800], [2800, 1100], [4000, 1600]), ELEME: tiers([1500, 1400], [3500, 2000]) },
  // 肯德基宅急送（广州路店）
  '3c143694-73d2-5adc-a3c2-93c165d1c4d9': { MEITUAN: tiers([0, 500], [5900, 700]), ELEME: tiers([1500, 1200]) },
  // 沙拉拉轻食(中式拌饭·张府园店)
  '98a215d4-10cc-5c34-8d05-a1009a315ff5': { MEITUAN: tiers([2000, 1200], [2800, 1500], [3800, 1700]), ELEME: tiers([3000, 1600], [4000, 1900]) },
  // 达美乐披萨（珠江路店）
  '113c40fb-4493-591b-a951-997b85ee8c3d': { MEITUAN: tiers([0, 500], [2000, 700], [9500, 1100]), ELEME: tiers([0, 500]) },
  // 瑞幸咖啡(鼓楼大润发店)
  '30b6a11e-0ca5-5878-aec0-5757b13c01d7': { MEITUAN: tiers([2000, 1050], [2800, 1350], [3800, 1550]), ELEME: tiers([1500, 800]) },
  // 喜茶(南京金鹰珠江路店)
  '47c52dc0-e25c-5be3-8487-b8dd6ef9c347': { MEITUAN: tiers([3800, 1300], [4800, 1500]), ELEME: tiers([1500, 600], [2500, 700], [3500, 800]) },
  // 拌将麻辣拌·麻辣烫(新街口店)
  'e7cbaff3-0b3d-5956-bf09-6bcd0a496d47': { MEITUAN: tiers([2100, 900], [2900, 1300], [3900, 1500]), ELEME: tiers([1500, 800], [3500, 1400], [4500, 1800]) },
  // 兰州牛肉面(珠江路中山大厦店)
  '9cc6b283-9f80-562a-94dd-fb231787325f': { MEITUAN: tiers([0, 500], [2900, 600], [3800, 800]) },
  // 蜜雪冰城·现磨咖啡(南京大学广州路店)
  '965e0158-66b4-5784-a41b-c8cf230edfa2': { MEITUAN: tiers(), ELEME: tiers([0, 500], [3500, 1000]) },
  // 麦当劳＆麦咖啡（南京广州路店）
  '184e30a2-a141-5cdb-b89a-aa00b7e69057': { MEITUAN: tiers([0, 500], [2800, 600]), ELEME: tiers([1500, 1100]) },
  // 袁记云饺(上海路店)
  '3115ad8c-a221-5425-ac72-0064cd7e8ef4': { MEITUAN: tiers([2000, 950], [2800, 1250], [3800, 1550]), ELEME: tiers([0, 600], [1500, 700], [3000, 1200]) },
  // 赛百味·三明治(江苏电视台店)
  '566a8538-72a1-5391-af87-2b7fc89a8da4': { MEITUAN: tiers([2000, 800], [2800, 1000]) },
  // 南京大牌档（1912总统府店）
  '4dcc7f6a-e015-58cb-bd49-300808452a18': { MEITUAN: tiers([2800, 1450], [3800, 1650], [5700, 1950]), ELEME: tiers([1500, 1300], [4500, 1900], [5500, 2600]) },
};
