-- Ordinary dishes remain eligible by default; mark known promotion/add-on items explicitly.
ALTER TABLE "dishes" ADD COLUMN "random_eligible" BOOLEAN NOT NULL DEFAULT true;

UPDATE "dishes"
SET "random_eligible" = false
WHERE "name" IN (
  '半颗温泉溏心蛋 - 必点单品',
  '雪碧(摩登罐)1罐',
  '【收藏福利】安格斯肥牛卷（1卷）',
  '点击上方⭐收藏，享6选1特价素菜',
  '点击上方⭐收藏，享6选1特价荤菜',
  '收藏礼⭐鲜虾蟹籽云吞1个',
  '收藏礼⭐随机饺子1个',
  '收藏礼⭐酱料1份',
  '【加量】海鲜汤',
  '【周一 · 能量启动】加1份面',
  '【周二 · 干货分享】加3个随机云吞',
  '【加量】3个随机云吞',
  '【加量】1份面',
  '娃哈哈 AD 钙奶(单点不送)'
);
