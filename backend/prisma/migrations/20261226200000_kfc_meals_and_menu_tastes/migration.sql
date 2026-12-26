-- Remove only the two unpriced pizzas. Preserve any references on other installations.
DELETE FROM dish_listings WHERE dish_id IN ('39097fd3-12c4-4b22-b6e6-a2055df8c60d', '0646e4f9-e2c1-4afd-b0d6-5d221034967a')
  AND price_cents IS NULL
  AND NOT EXISTS (SELECT 1 FROM candidates WHERE candidates.dish_id = dish_listings.dish_id)
  AND NOT EXISTS (SELECT 1 FROM record_dishes WHERE record_dishes.dish_id = dish_listings.dish_id);
DELETE FROM dishes WHERE id IN ('39097fd3-12c4-4b22-b6e6-a2055df8c60d', '0646e4f9-e2c1-4afd-b0d6-5d221034967a')
  AND NOT EXISTS (SELECT 1 FROM dish_listings WHERE dish_id = dishes.id);

-- Fill missing tastes only, without overwriting existing preferences or edits.
UPDATE dishes SET taste_tags_json = '["甜口","奶香"]' WHERE taste_tags_json IS NULL AND id IN (
  '614a01b3-cd08-53fb-b4b0-9e36b0c8af6e', -- 奇亚籽奶油南瓜露
  '9aa2e12a-0a45-59ba-a954-9145a4904835', -- 原叶轻乳茶(冷)
  '7e267488-0c8d-596d-ac3a-ee8068893c2d', -- 原叶轻乳茶(热)
  '3f4c20e8-dc97-574c-af83-94a4a304e169', -- 冬至五养木薯炖奶
  'a293e009-5d1e-5526-88d4-0e2d73cff9ba', -- 冬至五养拿铁
  '39816d2d-04a1-55dd-be8c-8598f1935fa6', -- 茶会·浓欧蕾
  '6a2b1b5b-ecc9-57e4-9bef-6c29e02e3a8b', -- 茶会·朗姆欧蕾
  '3e9377c0-c0a7-50d2-9401-2929f98823b4', -- 小黄油拿铁(原创)
  'f8f2bb86-5b6e-5767-8a7b-8ccb5cd8448b', -- 茉莉花香拿铁
  '2adeb87c-f585-55e9-92ef-9d82a89a2748', -- 经典泰奶
  '6a4791a3-ceaa-57ad-8433-b76135198520' -- 咸法酪泰奶
);
UPDATE dishes SET taste_tags_json = '["黑椒","咸香"]' WHERE taste_tags_json IS NULL AND id IN (
  '05b99856-0314-5a66-8f91-3779b7fa24fb' -- 黑椒意大利面 一份
);
UPDATE dishes SET taste_tags_json = '["咸香"]' WHERE taste_tags_json IS NULL AND id IN (
  'ad4d5353-0bef-5caa-bd11-50ef4caf43cd', -- 优级香料烤全腿（一只）
  '68ac4f32-7a17-572d-a603-c034626720b6', -- 【招牌】鲜烤鸡胸肉 一份
  '2f9f331a-b85a-53bc-bff1-06dd9afa7dc8', -- 帕米尔高原纯牛肉 一份
  'ac1af2f9-263c-5f30-9753-967edff094fb', -- 吮指原味鸡(2块/6块装)
  'ebf9fcfd-ca2b-5abf-90b4-5c2175ec8ef3', -- 【收藏福利】安格斯肥牛卷（1卷）
  'c0c9d6a8-ac86-584f-bbfc-4a407d401e74', -- 收藏礼⭐酱料1份
  '79660588-b3aa-5239-b860-ee0f246a18a6', -- 卤方干
  '7decfd33-0665-5464-9eee-d0336e79f37a', -- 卤翅根
  '92975a11-da9e-5439-a8ba-e47208c77b86', -- 5块麦乐鸡买一送一
  '5010a2bf-e793-5d7a-b9af-436270c84d00', -- 巨无霸
  'cd86a66b-93c3-5e6d-8cdd-d36c8d95559c', -- 美国风情土豆培根比萨
  '5e69d6c3-3722-5237-a932-bf987ec56d71', -- 鸭血(3块)
  'd3b9024e-aee1-5144-8cfc-bc0205291282', -- 荷包蛋(1个)
  '0f35b0ab-3eb6-5899-b12f-3f84882493c4', -- 川香鸡柳(1个)
  'e997bdea-a9ed-5b6e-9eca-fcb950770adc', -- 骨肉相连(1个)
  '9152bd1e-eb86-55f5-9b3c-46c185bc4058', -- 脆骨烤肠(1个)
  '7c36e83b-a583-5c5c-b606-7eef3ab96fcc', -- 翅根单人畅享4件套
  'ede2a098-e5c4-5b76-b0bd-635ee8837df4', -- 【猪肘堡上新】精选单人3件套
  '61f722f4-82ca-57ac-bf23-2c026aa0840f', -- 薯你任选4拼
  'c6fec5c0-439f-57e8-ac79-01423c48cb7f', -- 风味小食双拼
  '9bf7b602-20e4-58ef-8661-62ffc2b36c88', -- 【猪肘堡上新】猪肘堡畅享4件套
  'f7eb34d1-273e-5a35-9a96-4d71b7fde280', -- 塔塔翅根桶单人解馋餐
  '72ac94d3-399e-5915-bff9-5a95da53ee14', -- 「5-6 件任选」赛赛双人随心选(券)
  'abc4173b-37dd-5018-8e2d-c4d230862ac5', -- 暖芝意式 BMT 红薯三明治三件套
  '6e460fb0-3154-57bd-a844-883159c9e954', -- 「暖饮」经典 BIG5 三明治三件套
  'ac644afa-97f1-5cf6-a1b9-51f56839d2e8', -- 暖朋友热烤系列 1+1 随心选
  '2fcf0d22-064b-5ee2-a9ab-cfadf1b63efc', -- 焕活动动餐三明治三件套
  '15aa9fac-f34f-5a0d-9ed8-07017c92556e', -- 超值双拼三明治随心选 3-4 件套（券）
  '0dc98fb0-523d-573b-9078-3d1ad74d08d7', -- 「美团限定」三明治加料两件套随心选
  'afe56c42-567b-5423-b870-f5f40d1d959a', -- 【无肉不欢】人气四拼随心配
  '052c1d70-c024-57bc-86f8-7386f2fb7b53', -- 【饱足双人餐】两荤两素真香随心配
  '0abb6051-7dfb-570d-80ca-f88828759d74', -- 【金陵烤鸭+招牌鳜鱼】品质家庭随心选套餐
  'bec72b5c-0f42-40ef-b5f0-cb914fbd8104', -- 德克萨斯风味烤肉披萨
  'b26c0faa-6a42-4148-9eef-66dba562d12c', -- 美式腊肠多多披萨
  'f00ae6fa-f47d-425f-a5ca-f4613205499a', -- 翅虾大满足小食5件
  '9e7c323e-e65d-42ad-9b5a-7424211fb903' -- 必胜小食盒4件
);
UPDATE dishes SET taste_tags_json = '["椒香"]' WHERE taste_tags_json IS NULL AND id IN (
  '4691e268-5b68-5c4b-925f-11382acfd9de' -- 椒香明炉烤鸡腿肉 一份
);
UPDATE dishes SET taste_tags_json = '["清淡","鲜香"]' WHERE taste_tags_json IS NULL AND id IN (
  '7d093e61-0175-559e-883c-26b4f153936f', -- 炙烤银鲷鱼 一份
  '96e72e08-191f-5dd3-9eab-2d78efbc06f6', -- 嫩烤青虾仁 一份
  'f55d8e4d-6fe8-5550-ba9c-82294e0baddf', -- ★★经典骨汤
  'f0478980-a224-5f3a-b138-44ce89e08b52', -- 收藏礼⭐鲜虾蟹籽云吞1个
  '82eb1d22-a52f-55c8-8045-89da0159f089', -- 【加量】海鲜汤
  '88cbfbf7-0f0d-5260-be69-cdaf061999d5', -- 【进店必点】超值云吞 2 件套
  'cdd3e075-ecdc-5528-8f06-e4d96d06b4e0', -- 【强烈推荐】鲜虾自选单人餐
  '91df9be9-a8f4-5ea2-b022-9c618ca12381', -- 虾滑(1个)
  'b08fa7bd-835b-5131-b956-7c1b5b2f183d', -- 【得王牌亮相吧唧】金枪鱼系列三明治二件套
  'a9d81864-2547-5b75-b959-086f9f7440ab', -- 焕活动动餐能量碗二件套
  '485acb16-dba3-5ec7-833b-a7ea6013d4d7', -- 【淮扬雅味】喜乐三拼随心配
  'c4cc3625-4db7-52c1-9080-62e4dc3f0375', -- 【冬时暖膳】滋补双人餐
  'c9bd618b-c715-5199-866f-ed1a7d24d7e2', -- 招牌鸡汤套餐随心配
  'f2322ca6-b190-58f1-af65-7cdbbafbf9c1', -- 新品鸡汤套餐随心配
  'd25f10bd-91b0-5043-9cec-61ec25f720e0' -- 冬季暖食鲜蔬汤锅(肉肉自选)
);
UPDATE dishes SET taste_tags_json = '["清淡"]' WHERE taste_tags_json IS NULL AND id IN (
  'a0597d8b-4b6a-50ad-96bc-1bd5372b6667', -- 清炒油菜芯（每份/90g）
  '46dbfd21-d618-5985-8923-37bd5e8d040d', -- 黑米饭 一份
  'c71639d8-0123-539d-bbb7-9cfa6be7ea37', -- 劲爽非油炸方便面（1块）◆◆
  '0546c90e-f00d-55f1-8a84-0776ae7333a2', -- 点击上方⭐收藏，享6选1特价素菜
  'ad4910c3-a875-5223-a745-252d4b3c74df', -- 娃娃菜（约65克5～6片）
  '2c91d275-a0ea-5601-9780-c80cffb82e27', -- 【周一 · 能量启动】加1份面
  '909cb5b9-0c6f-5985-aa60-8714f2a7108f' -- 【加量】1份面
);
UPDATE dishes SET taste_tags_json = '["香草","清淡"]' WHERE taste_tags_json IS NULL AND id IN (
  '787fba01-88b5-5675-9b19-5e6c52ded7b3' -- 香料混合烤蔬（每份/120g）
);
UPDATE dishes SET taste_tags_json = '["酸甜"]' WHERE taste_tags_json IS NULL AND id IN (
  'a1995f39-d772-5536-8252-57ab835146fb', -- 傣味小煎鸡菠萝拌饭-配奶油南瓜露（热）
  '1afd2cd4-01df-5b69-b9a3-6ae86cc6050a', -- 热柠檬红茶
  'e8cc357c-2447-5861-a84a-58da88032d42', -- 柠檬水
  '3af5789a-a867-508e-ac66-49d0ef5048b9', -- 夏威夷风情比萨
  'cc35d082-a893-541e-8a19-75a0efa3c286', -- 芋圆葡萄
  'b62b8b5c-d27b-53eb-8808-50db70adf3d6', -- 冰鲜柠檬水
  '1af32259-bab2-5406-ab9e-cfa0ed7625b7', -- 芝士葡萄
  '2d8cdae1-07e5-5ebf-ba47-24fb462d8ffe', -- 酷黑莓桑(首创)
  '17ddccaf-2c17-5f41-a00c-c7423a1f29e5', -- 紫葡萄茉莉冰奶
  'd32286d8-4bed-5aa8-94e9-8415515b5052' -- 小苹果茉莉冰奶
);
UPDATE dishes SET taste_tags_json = '["咸香","香草"]' WHERE taste_tags_json IS NULL AND id IN (
  '433db513-d2dd-5415-a4a9-bb17ba133583', -- 招牌烤鸡胸套餐-配奶油南瓜露（热）
  '7fa158cb-37a0-4790-b63d-a99054fd38bc' -- 普罗旺斯风味嫩鸡披萨
);
UPDATE dishes SET taste_tags_json = '["香甜"]' WHERE taste_tags_json IS NULL AND id IN (
  '16dd5a4f-5422-556b-943f-7a00e9712eaf', -- 脆皮年糕串3串
  '82a512dd-7a39-5943-a341-42d818716373', -- 【夜宵专享】脆皮年糕串
  '087183dd-dc51-529a-8121-75c69c2514d7' -- 【1个】香芋地瓜丸
);
UPDATE dishes SET taste_tags_json = '["甜口","香辣"]' WHERE taste_tags_json IS NULL AND id IN (
  'd62d644c-0cc5-5214-844a-e6b3773e6207' -- 甜辣喷醋生炸大鸡架4块
);
UPDATE dishes SET taste_tags_json = '["清淡","茶香"]' WHERE taste_tags_json IS NULL AND id IN (
  '2be1a5c7-327b-58ee-8640-52e118a3c203', -- 茉莉绿茶无糖
  'a10a535a-9ac3-5d08-b15e-d8478a6add27', -- 茉莉绿茶
  'c25ac112-0202-5dcf-8adc-c748a2fc058f' -- 鲜萃轻轻茉莉
);
UPDATE dishes SET taste_tags_json = '["咖喱","咸香"]' WHERE taste_tags_json IS NULL AND id IN (
  '09308d1a-fe85-5a42-9352-9cac4fd2ad8d' -- 咖喱烤椰肉酥脆皮鸡(2/6块)
);
UPDATE dishes SET taste_tags_json = '["麻辣"]' WHERE taste_tags_json IS NULL AND id IN (
  'eda1a6ba-e9ec-55bd-b082-a03b6e2e3d5d', -- ★★秘制双拼干拌
  '54856fcc-ecc8-553f-a825-935ef08b295d', -- 【店长推荐】精选50选11(吃饱饱)
  'b5a0dadb-fca2-5a40-bcd5-d1e13bc1e501', -- 干饭魂精选【40选9】单人餐
  'f1e19ead-8d47-579e-8a26-1875beded195' -- 爆款自选【5荤3素】单人餐
);
UPDATE dishes SET taste_tags_json = '["鲜香"]' WHERE taste_tags_json IS NULL AND id IN (
  'f26bc7d8-fbae-5a99-9e37-28aed2b73344', -- 点击上方⭐收藏，享6选1特价荤菜
  '0c53e618-49a6-5187-9008-36c81614aa3f', -- 收藏礼⭐随机饺子1个
  'b1ac45d4-74c5-5c0f-a6f5-16a3d1e58008', -- 【周二 · 干货分享】加3个随机云吞
  '22a73516-45dc-56d4-977b-d946db43f2d9', -- 【加量】3个随机云吞
  '47eb40fa-f222-5938-930a-66fa8fa076d2', -- 【人气爆款5选2】双比萨套餐
  '95d76202-ebc3-5d02-b0f0-4f2673cff43b', -- 摩洛哥风情浓溢鸡腿肉比萨
  'fb298548-0f22-58e2-9126-ed2e1b38e35f', -- 【单人随心配】自选汉堡+自选小食 X2
  'eafc72c1-8962-5fa0-a017-db538fa81fdb', -- 【徐福推荐】精选单人5件套
  '598512fb-274f-5a42-9026-abb704f6aa34', -- 【招牌必点】双人套餐
  '49206f0a-5e7f-5047-bc54-25cb54ff815f' -- 【南京风味】家庭欢聚套餐
);
UPDATE dishes SET taste_tags_json = '["酱香"]' WHERE taste_tags_json IS NULL AND id IN (
  'f98f72fe-05eb-5977-956b-5e35ebe6e33c', -- "摇一摇" 网红混酱干拌自选云饺
  'd9e18578-b9a6-5281-8fb8-89b0cdefa9ab', -- 京式炸酱面
  '45df007b-29db-5a60-98d2-77286dce025a', -- 炸酱面+排骨汤🔥🔥
  '741a9f57-d17b-561b-8d0e-5f54caa3e5d5' -- 香烤牛肉三明治三件套
);
UPDATE dishes SET taste_tags_json = '["芝士","咸香"]' WHERE taste_tags_json IS NULL AND id IN (
  'f1713932-c594-52f7-8bbd-c4c39f1c9367', -- 双层吉士汉堡套餐
  'c9b02079-75d8-5ead-86bb-672ac8f2fcc3', -- 暖芝牛肋立方红薯三明治三件套
  'a8474ce0-5d26-5e93-b3e2-be9cb3a71e06', -- 暖芝牛肋立方红薯三明治二件套
  'fa5b0f33-94a3-5ec6-a408-8d941967c035', -- 暖芝牛肋立方红薯三明治四件套
  '13bd3a1d-92fd-5e46-9670-2adc90995b0e', -- 热烤三重芝香牛肋立方三明治三件套
  '78ae6375-f6c5-5759-9d85-6d91a92a2859', -- 热烤三重芝香牛肋立方三明治二件套
  'd59e05b1-df83-591d-ae1b-9803f8fbbbf5', -- 热烤三重芝香牛肋立方三明治四件套
  '08e01d7f-ce73-5d80-8990-4621c72b0f01', -- 牛肋立方鲜蔬三明治三件套
  'c6e26530-25e4-4273-a2ec-0124cc06c5b9', -- 薯角培根披萨
  'bb248267-7afa-4979-bc99-8c46c97f0bb4' -- 超级至尊披萨
);
UPDATE dishes SET taste_tags_json = '["酸甜","酱香"]' WHERE taste_tags_json IS NULL AND id IN (
  '3c514774-66f9-5aad-b331-c3064528ed9a', -- 经典意式肉酱比萨
  'c5ac7c3c-8ff2-59ad-8924-58dcf7648676', -- 【随心选】肉酱意面
  '51369b59-c4b5-4ccb-8533-20f066896cae' -- 意式肉酱披萨
);
UPDATE dishes SET taste_tags_json = '["咸香","奶香"]' WHERE taste_tags_json IS NULL AND id IN (
  'b82790ba-f999-5c7f-9cf2-862fc63f8048' -- 金沙咸蛋黄嫩鸡比萨
);
UPDATE dishes SET taste_tags_json = '["甜口"]' WHERE taste_tags_json IS NULL AND id IN (
  '28af2a1f-faad-533c-965a-db9d060fff77', -- 娃哈哈 AD 钙奶(单点不送)
  '72fbeb14-7bf7-5910-992c-5b02998fe7f4', -- 罐装7喜
  'dc0f2be5-68e8-52f7-b99e-9608b296880a' -- 【金陵招牌】美龄粥暖心三件套
);
UPDATE dishes SET taste_tags_json = '["孜然","咸香"]' WHERE taste_tags_json IS NULL AND id IN (
  '11bdef0c-dd97-5d60-84de-c26f598d25df' -- 孜然猪肉片(50g)
);
UPDATE dishes SET taste_tags_json = '["茶香","奶香"]' WHERE taste_tags_json IS NULL AND id IN (
  'a831d647-4d8e-55d5-964d-b4b3bb5d3242', -- 千目抹茶茉莉
  '07557377-fa16-5f31-9e45-db9619ef5b32' -- 云顶芝士抹茶
);
UPDATE dishes SET taste_tags_json = '["奶香","咖啡"]' WHERE taste_tags_json IS NULL AND id IN (
  'dd95392d-7c1b-5b8f-be81-73c198e93afd', -- 鲜奶拿铁
  '58ee89c3-3544-5b6d-a2d9-224347ccadc8', -- 茉莉鲜奶拿铁
  '40f6e530-3676-5ca4-bd5c-fda1dfd0ee8a' -- 生椰拿铁
);
UPDATE dishes SET taste_tags_json = '["甜口","酱香"]' WHERE taste_tags_json IS NULL AND id IN (
  '6c73a7b7-4155-5b8a-b63c-d4c27fb2d30b' -- 照烧鸡蛋料双拼三明治三件套
);
UPDATE dishes SET taste_tags_json = '["家常"]' WHERE taste_tags_json IS NULL AND id IN (
  '4486c546-e52b-5342-bc74-b0d3f2f9492e', -- 鲜菜现炒随心选
  'a6332f41-0d98-59cc-88c8-c424b21dd700', -- 超值单人随心选
  '8b097c1a-2258-588c-8e71-f11bc8ce36af', -- 甄选招牌随心选
  '6c9c2b94-b97b-5ade-83ad-fbdf5102a7a7', -- 招牌双人随心选
  '4d8f693d-ca53-5550-b907-cc85c7963676', -- 【锅气足】鲜菜现炒单人餐
  'c650b01a-d573-5cf6-9569-120e996e5de2', -- 【臻选轻奢】招牌鲜炒单人餐
  'e2b3726a-3783-5986-a3de-eeb5b7ba9fd8', -- 【顶配5件套】招牌双荤单人餐
  'ed863e51-306f-5520-9d13-ff25e25fd8de', -- 【7件套】豪华双人餐随心选
  '09005983-b904-55ef-ad27-39bdd9d40a32', -- 品质现炒单人餐 M
  'a2d645a7-96ed-5295-ab4c-f88b9b7475a9', -- 臻选鲜炒尊享餐 M
  'cb4c1583-49cc-51aa-9cbc-63bf376fd286', -- 品质现炒双人餐 M
  '22f015ef-3c66-5e61-9ffe-2e1531ee81ce', -- 鲜菜现炒单人餐
  '820a89de-ad43-58e2-92de-2fc0ebae412e', -- 【双人餐】小锅鲜炒优选餐
  '2ce1bf03-bfad-536d-8c22-1826c9910da1', -- 超值工作餐随心配
  '172d6b5c-8c44-5b4d-b456-de11c2b28418', -- 招牌菜随心配
  '84ddc06d-5c0d-5975-bd10-5017ddfcfc4f', -- 元气满满随心配
  '86c38fc6-9388-52fd-8217-62b437e62ec3', -- 冠军推荐套餐
  '4c484ae9-347f-560a-bac7-64f832dc3e76', -- 暖冬双人分享套餐
  '69fa83a3-a41e-5638-9662-7de00f04fef2' -- 双人欢享套餐
);
UPDATE dishes SET taste_tags_json = '["香辣"]' WHERE taste_tags_json IS NULL AND id IN (
  '32746c4f-8292-512c-98f1-b0707cbd21d2' -- 下饭一碗香
);
UPDATE dishes SET taste_tags_json = '["醇苦","咖啡"]' WHERE taste_tags_json IS NULL AND id IN (
  '7e3e5281-a834-514a-83b1-e1d0e8175679', -- 小黄油美式
  'c287013d-8ac5-5b37-b6ac-2de0632ce115', -- 云南深烘美式
  '0a4886be-0712-55f7-8526-14c4d34b063e' -- 99%可可黑巧美式
);
UPDATE dishes SET taste_tags_json = '["鲜香","香草"]' WHERE taste_tags_json IS NULL AND id IN (
  '1323bb3a-061a-4f94-a56c-6102c782f623' -- 香草凤尾虾[3只装]
);

INSERT INTO dishes (id, shop_id, name, image_url, category, taste_tags_json, allergen_tags_json, portion, created_at, updated_at, description, random_eligible)
SELECT * FROM (VALUES
  ('86566df1-889f-49a9-8ed5-ee2915fe8cfe', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '招牌汉堡4件套', '/food/meituan-integrated/kfc-meal-1.webp', '单人超值', '["咸香"]', '["乳制品"]', 'REGULAR', '2026-12-26 14:48:00', '2026-12-26 14:48:00', NULL, 1),
  ('61d6b35e-1ed5-47c9-a998-d0a16ba0657d', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '堡卷随心选3件套', '/food/meituan-integrated/kfc-meal-2.webp', '单人超值', '["咸香"]', NULL, 'REGULAR', '2026-12-26 14:48:00', '2026-12-26 14:48:00', NULL, 1),
  ('fbc4be2a-8fd7-46b2-9442-a5ceb67f6d13', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '人气明星随心配', '/food/meituan-integrated/kfc-meal-3.webp', '单人超值', '["咸香"]', NULL, 'REGULAR', '2026-12-26 14:48:00', '2026-12-26 14:48:00', NULL, 1),
  ('025f1d12-0e1b-4ced-8016-499b170c872e', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '和牛堡随心配', '/food/meituan-integrated/kfc-meal-4.webp', '单人超值', '["咸香","芝士"]', '["牛肉","乳制品"]', 'REGULAR', '2026-12-26 14:48:00', '2026-12-26 14:48:00', NULL, 1),
  ('d9577423-c228-441c-870a-8181e7602acd', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '黄油小熊玩具单人餐', '/food/meituan-integrated/kfc-meal-5.webp', '单人超值', '["微辣","香辣"]', '["辣椒"]', 'REGULAR', '2026-12-26 14:48:00', '2026-12-26 14:48:00', NULL, 1),
  ('3b4b0168-2f47-47a3-822e-b16f9ec34beb', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '经典辣堡王炸双人餐(7件套)', '/food/meituan-integrated/kfc-meal-6.webp', '多人分享', '["香辣"]', '["辣椒","乳制品"]', 'REGULAR', '2026-12-26 14:48:00', '2026-12-26 14:48:00', NULL, 1),
  ('f761b40f-d03e-4a06-b3b9-27b29593e40b', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '双堡丰盛双人畅选桶', '/food/meituan-integrated/kfc-meal-7.webp', '多人分享', '["咸香"]', NULL, 'REGULAR', '2026-12-26 14:48:00', '2026-12-26 14:48:00', NULL, 1),
  ('8ec04baf-c269-4440-80eb-50a391d8c927', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '吃鸡丰盛三人畅选桶', '/food/meituan-integrated/kfc-meal-8.webp', '多人分享', '["咸香"]', NULL, 'REGULAR', '2026-12-26 14:48:00', '2026-12-26 14:48:00', NULL, 1),
  ('f35f9057-24d1-4cdb-8349-73ff0c58c49d', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '欢聚大满足四人畅选桶', '/food/meituan-integrated/kfc-meal-9.webp', '多人分享', '["咸香"]', NULL, 'REGULAR', '2026-12-26 14:48:00', '2026-12-26 14:48:00', NULL, 1),
  ('e107f077-eddc-4c5b-a166-c00824c5c503', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '暹罗厘普玩具双人餐', '/food/meituan-integrated/kfc-meal-10.webp', '多人分享', '["微辣","香辣"]', '["辣椒"]', 'REGULAR', '2026-12-26 14:48:00', '2026-12-26 14:48:00', NULL, 1)
) WHERE EXISTS (SELECT 1 FROM shop_listings WHERE id = '3e18d3d5-a80d-534d-9c0c-6b7baeec842c');

INSERT INTO dish_listings (id, dish_id, shop_id, shop_listing_id, availability, price_cents, packaging_fee_cents, discount_cents, created_at, updated_at, sales_count)
SELECT * FROM (VALUES
  ('eb645753-cb90-45c7-8c5d-7c6fd2852109', '86566df1-889f-49a9-8ed5-ee2915fe8cfe', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '3e18d3d5-a80d-534d-9c0c-6b7baeec842c', 'AVAILABLE', 3380, 0, 0, '2026-12-26 14:48:00', '2026-12-26 14:48:00', 200),
  ('7c38399d-d7bd-486a-a862-3e50cf4fea4a', '61d6b35e-1ed5-47c9-a998-d0a16ba0657d', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '3e18d3d5-a80d-534d-9c0c-6b7baeec842c', 'AVAILABLE', 3380, 0, 0, '2026-12-26 14:48:00', '2026-12-26 14:48:00', 63),
  ('e30b6a57-1956-4d6e-8f90-5b4ed614be23', 'fbc4be2a-8fd7-46b2-9442-a5ceb67f6d13', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '3e18d3d5-a80d-534d-9c0c-6b7baeec842c', 'AVAILABLE', 4080, 0, 0, '2026-12-26 14:48:00', '2026-12-26 14:48:00', 32),
  ('dccdbefc-8cfd-4f55-b494-b3e034085d1f', '025f1d12-0e1b-4ced-8016-499b170c872e', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '3e18d3d5-a80d-534d-9c0c-6b7baeec842c', 'AVAILABLE', 4290, 0, 0, '2026-12-26 14:48:00', '2026-12-26 14:48:00', 7),
  ('a37642ba-4930-4aae-956b-66442ef741da', 'd9577423-c228-441c-870a-8181e7602acd', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '3e18d3d5-a80d-534d-9c0c-6b7baeec842c', 'AVAILABLE', 3380, 0, 0, '2026-12-26 14:48:00', '2026-12-26 14:48:00', 2),
  ('79ea511f-6e1d-44c1-9756-047b82e1dae2', '3b4b0168-2f47-47a3-822e-b16f9ec34beb', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '3e18d3d5-a80d-534d-9c0c-6b7baeec842c', 'AVAILABLE', 4940, 0, 0, '2026-12-26 14:48:00', '2026-12-26 14:48:00', 94),
  ('1563ac3c-971f-42bc-aec8-1a19755d508e', 'f761b40f-d03e-4a06-b3b9-27b29593e40b', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '3e18d3d5-a80d-534d-9c0c-6b7baeec842c', 'AVAILABLE', 6150, 0, 0, '2026-12-26 14:48:00', '2026-12-26 14:48:00', 21),
  ('9b1307a6-ced7-44f1-a0c6-fc033c192c73', '8ec04baf-c269-4440-80eb-50a391d8c927', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '3e18d3d5-a80d-534d-9c0c-6b7baeec842c', 'AVAILABLE', 7880, 0, 0, '2026-12-26 14:48:00', '2026-12-26 14:48:00', 14),
  ('41967638-9d26-4c92-b967-68d3205daa71', 'f35f9057-24d1-4cdb-8349-73ff0c58c49d', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '3e18d3d5-a80d-534d-9c0c-6b7baeec842c', 'AVAILABLE', 9980, 0, 0, '2026-12-26 14:48:00', '2026-12-26 14:48:00', 24),
  ('4f7b5173-969a-49ba-bf12-4e3e71dbb7bd', 'e107f077-eddc-4c5b-a166-c00824c5c503', '3c143694-73d2-5adc-a3c2-93c165d1c4d9', '3e18d3d5-a80d-534d-9c0c-6b7baeec842c', 'AVAILABLE', 4990, 0, 0, '2026-12-26 14:48:00', '2026-12-26 14:48:00', 8)
) WHERE EXISTS (SELECT 1 FROM shop_listings WHERE id = '3e18d3d5-a80d-534d-9c0c-6b7baeec842c');
