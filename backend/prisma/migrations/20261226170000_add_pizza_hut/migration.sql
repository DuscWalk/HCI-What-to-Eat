-- Extend active Meituan snapshots only. Empty databases use the full JSON import.
INSERT INTO shops (id, name, image_url, category, distance_meters, created_at, updated_at)
SELECT * FROM (VALUES
  ('f2739395-ea27-4aba-8502-94e3a16def48', '必胜客（环亚凯瑟琳店）', '/food/meituan-integrated/pizza-hut-shop.webp', '汉堡披萨', 1300, '2026-12-26 12:10:00', '2026-12-26 12:10:00')
) WHERE EXISTS (SELECT 1 FROM shops WHERE id = '113c40fb-4493-591b-a951-997b85ee8c3d' AND archived = 0);

INSERT INTO dishes (id, shop_id, name, image_url, category, taste_tags_json, allergen_tags_json, portion, created_at, updated_at, description, random_eligible)
SELECT * FROM (VALUES
  ('7fa158cb-37a0-4790-b63d-a99054fd38bc', 'f2739395-ea27-4aba-8502-94e3a16def48', '普罗旺斯风味嫩鸡披萨', '/food/meituan-integrated/pizza-hut-1.webp', '超值披萨', '["家常"]', '["乳制品"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '2人份', 1),
  ('c6e26530-25e4-4273-a2ec-0124cc06c5b9', 'f2739395-ea27-4aba-8502-94e3a16def48', '薯角培根披萨', '/food/meituan-integrated/pizza-hut-2.webp', '超值披萨', '["家常"]', '["乳制品"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '3人份', 1),
  ('bec72b5c-0f42-40ef-b5f0-cb914fbd8104', 'f2739395-ea27-4aba-8502-94e3a16def48', '德克萨斯风味烤肉披萨', '/food/meituan-integrated/pizza-hut-3.webp', '超值披萨', '["家常"]', '["乳制品"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '多汁嫩滑', 1),
  ('51369b59-c4b5-4ccb-8533-20f066896cae', 'f2739395-ea27-4aba-8502-94e3a16def48', '意式肉酱披萨', '/food/meituan-integrated/pizza-hut-4.webp', '超值披萨', '["家常"]', '["乳制品"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', NULL, 1),
  ('b26c0faa-6a42-4148-9eef-66dba562d12c', 'f2739395-ea27-4aba-8502-94e3a16def48', '美式腊肠多多披萨', '/food/meituan-integrated/pizza-hut-5.webp', '超值披萨', '["家常"]', '["乳制品"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '2人份', 1),
  ('39097fd3-12c4-4b22-b6e6-a2055df8c60d', 'f2739395-ea27-4aba-8502-94e3a16def48', '奶香双重芝士多多披萨', '/food/meituan-integrated/pizza-hut-6.webp', '超值披萨', '["家常"]', '["乳制品"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '2人份', 0),
  ('ee97d49d-f365-4ebb-ad12-eaa443a9dd7e', 'f2739395-ea27-4aba-8502-94e3a16def48', '金枕榴莲菠菠披萨', '/food/meituan-integrated/pizza-hut-7.webp', '榴莲披萨', '["甜口"]', '["乳制品"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '清爽酸甜', 1),
  ('9f559a1e-ff15-4767-8142-1272bf5a127f', 'f2739395-ea27-4aba-8502-94e3a16def48', '金枕榴莲多多狂欢披萨', '/food/meituan-integrated/pizza-hut-8.webp', '榴莲披萨', '["甜口"]', '["乳制品"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '香气浓郁', 1),
  ('13067a85-6e9c-43d5-b1b7-ae95f5b7feff', 'f2739395-ea27-4aba-8502-94e3a16def48', '金枕榴莲芒芒披萨', '/food/meituan-integrated/pizza-hut-9.webp', '榴莲披萨', '["甜口"]', '["乳制品"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '香甜软糯', 1),
  ('5d23f83a-f2b6-481e-95a8-28855b30c7c3', 'f2739395-ea27-4aba-8502-94e3a16def48', '榴莲风味芒果菠萝披萨', '/food/meituan-integrated/pizza-hut-10.webp', '榴莲披萨', '["甜口"]', '["乳制品"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '2人份', 1),
  ('bb248267-7afa-4979-bc99-8c46c97f0bb4', 'f2739395-ea27-4aba-8502-94e3a16def48', '超级至尊披萨', '/food/meituan-integrated/pizza-hut-11.webp', '超级至尊披萨', '["家常"]', '["乳制品"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '2人份', 1),
  ('0646e4f9-e2c1-4afd-b0d6-5d221034967a', 'f2739395-ea27-4aba-8502-94e3a16def48', '意式肉酱超级至尊披萨', '/food/meituan-integrated/pizza-hut-12.webp', '超级至尊披萨', '["家常"]', '["乳制品"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '浓郁、酸甜', 0),
  ('f00ae6fa-f47d-425f-a5ca-f4613205499a', 'f2739395-ea27-4aba-8502-94e3a16def48', '翅虾大满足小食5件', '/food/meituan-integrated/pizza-hut-13.webp', '小食/甜品', '["家常"]', '["海鲜"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '5件任选', 1),
  ('9e7c323e-e65d-42ad-9b5a-7424211fb903', 'f2739395-ea27-4aba-8502-94e3a16def48', '必胜小食盒4件', '/food/meituan-integrated/pizza-hut-14.webp', '小食/甜品', '["家常"]', NULL, 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '4件任选', 1),
  ('53978f6b-5204-460c-8208-c10a845a1ae9', 'f2739395-ea27-4aba-8502-94e3a16def48', '椰椰奶香玉米条', '/food/meituan-integrated/pizza-hut-15.webp', '小食/甜品', '["甜口"]', '["乳制品"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '浓郁椰香', 0),
  ('4ca093d0-5934-46db-94f3-092d4d27f5cc', 'f2739395-ea27-4aba-8502-94e3a16def48', '浓情香鸡翼4只', '/food/meituan-integrated/pizza-hut-16.webp', '小食/甜品', '["香辣"]', '["辣椒"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', NULL, 1),
  ('fa8853ca-cc1b-4eff-bcfe-c9b97733dd9b', 'f2739395-ea27-4aba-8502-94e3a16def48', '浓情香鸡翼2只', '/food/meituan-integrated/pizza-hut-17.webp', '小食/甜品', '["香辣"]', '["辣椒"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '味香入骨', 0),
  ('1323bb3a-061a-4f94-a56c-6102c782f623', 'f2739395-ea27-4aba-8502-94e3a16def48', '香草凤尾虾[3只装]', '/food/meituan-integrated/pizza-hut-18.webp', '小食/甜品', '["家常"]', '["海鲜"]', 'REGULAR', '2026-12-26 12:10:00', '2026-12-26 12:10:00', '弹嫩、香酥可口', 0)
) WHERE EXISTS (SELECT 1 FROM shops WHERE id = 'f2739395-ea27-4aba-8502-94e3a16def48' AND archived = 0);

INSERT INTO shop_listings (id, shop_id, platform_code, availability, eta_minutes, delivery_fee_cents, rating_tenths, sales_count, negative_review_rate_permille, created_at, updated_at)
SELECT * FROM (VALUES
  ('236bdb3a-203d-4c62-901b-6ca53d21b66e', 'f2739395-ea27-4aba-8502-94e3a16def48', 'MEITUAN', 'AVAILABLE', 35, NULL, 47, 1000, NULL, '2026-12-26 12:10:00', '2026-12-26 12:10:00')
) WHERE EXISTS (SELECT 1 FROM shops WHERE id = 'f2739395-ea27-4aba-8502-94e3a16def48' AND archived = 0);

INSERT INTO dish_listings (id, dish_id, shop_id, shop_listing_id, availability, price_cents, packaging_fee_cents, discount_cents, created_at, updated_at, sales_count)
SELECT * FROM (VALUES
  ('387e3413-e5a1-4901-a7df-cb5202e6461f', '7fa158cb-37a0-4790-b63d-a99054fd38bc', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 4250, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 4),
  ('3b3f0962-39f4-4b60-a9cf-f6f87ce1868a', 'c6e26530-25e4-4273-a2ec-0124cc06c5b9', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 3250, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 19),
  ('9b430932-b653-4ccc-bf8a-d3e4ca78b6b0', 'bec72b5c-0f42-40ef-b5f0-cb914fbd8104', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 3250, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 30),
  ('6fa64452-0b46-4c9c-85cc-cbb199ecaff6', '51369b59-c4b5-4ccb-8533-20f066896cae', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 2850, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 29),
  ('e1361509-06b1-4c98-9eb8-e3fac2ae5aeb', 'b26c0faa-6a42-4148-9eef-66dba562d12c', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 3340, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 3),
  ('1f2223eb-bd33-4995-9282-5f81f8fe1eca', '39097fd3-12c4-4b22-b6e6-a2055df8c60d', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', NULL, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 7),
  ('2ebced11-1d7c-4d16-8c54-f511a53e0e52', 'ee97d49d-f365-4ebb-ad12-eaa443a9dd7e', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 4840, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 20),
  ('c40bda5e-0d4d-4e33-a6e5-2799e3d2175d', '9f559a1e-ff15-4767-8142-1272bf5a127f', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 5740, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 12),
  ('6476511f-346a-41a7-a069-f921451daa79', '13067a85-6e9c-43d5-b1b7-ae95f5b7feff', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 5840, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 0),
  ('c9f5990d-27ad-46bb-9c82-f35a0b240aa1', '5d23f83a-f2b6-481e-95a8-28855b30c7c3', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 4840, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 1),
  ('d31cb1a5-847c-4d9a-9743-a6751ca273fd', 'bb248267-7afa-4979-bc99-8c46c97f0bb4', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 6840, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 5),
  ('564802fd-9012-4f21-b468-1104394c3951', '0646e4f9-e2c1-4afd-b0d6-5d221034967a', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', NULL, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 2),
  ('f3855065-7dd9-4980-aa8c-b44ada454970', 'f00ae6fa-f47d-425f-a5ca-f4613205499a', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 4190, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 20),
  ('663a0718-2ff1-4075-b045-db4692f3b4ff', '9e7c323e-e65d-42ad-9b5a-7424211fb903', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 3490, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 22),
  ('caa17e50-03d2-49bc-93fa-d9d0da66167e', '53978f6b-5204-460c-8208-c10a845a1ae9', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 1400, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 100),
  ('779d004c-6fdc-44ea-ac22-227ba0ec194b', '4ca093d0-5934-46db-94f3-092d4d27f5cc', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 2950, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 25),
  ('5a7d3b1c-7e68-4359-87cc-f74024e8fa6f', 'fa8853ca-cc1b-4eff-bcfe-c9b97733dd9b', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 1550, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 39),
  ('78a93a8f-c0c6-4037-9c3e-34985bdb51c5', '1323bb3a-061a-4f94-a56c-6102c782f623', 'f2739395-ea27-4aba-8502-94e3a16def48', '236bdb3a-203d-4c62-901b-6ca53d21b66e', 'AVAILABLE', 1550, 0, 0, '2026-12-26 12:10:00', '2026-12-26 12:10:00', 200)
) WHERE EXISTS (SELECT 1 FROM shops WHERE id = 'f2739395-ea27-4aba-8502-94e3a16def48' AND archived = 0);
