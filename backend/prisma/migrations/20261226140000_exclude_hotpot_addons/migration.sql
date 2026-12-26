-- Keep these ingredients, soup bases and plain rice on the menu only.
UPDATE "dishes" SET "random_eligible" = false
WHERE "id" IN (
  '46dbfd21-d618-5985-8923-37bd5e8d040d', -- 黑米饭 一份
  'c71639d8-0123-539d-bbb7-9cfa6be7ea37', -- 劲爽非油炸方便面（1块）◆◆
  '9d134977-8f0c-5ddb-8719-2ba3bdcc8d21', -- 原味整切牛肉片（2片）
  'f55d8e4d-6fe8-5550-ba9c-82294e0baddf', -- ★★经典骨汤
  '9cc291a3-9024-58fc-bab4-822e330a8496', -- 安格斯肥牛卷（3卷）
  'eda1a6ba-e9ec-55bd-b082-a03b6e2e3d5d', -- ★★秘制双拼干拌
  'ad4910c3-a875-5223-a745-252d4b3c74df', -- 娃娃菜（约65克5～6片）
  '5e69d6c3-3722-5237-a932-bf987ec56d71', -- 鸭血(3块)
  'd3b9024e-aee1-5144-8cfc-bc0205291282', -- 荷包蛋(1个)
  '91df9be9-a8f4-5ea2-b022-9c618ca12381', -- 虾滑(1个)
  '0f35b0ab-3eb6-5899-b12f-3f84882493c4', -- 川香鸡柳(1个)
  'e997bdea-a9ed-5b6e-9eca-fcb950770adc', -- 骨肉相连(1个)
  '9152bd1e-eb86-55f5-9b3c-46c185bc4058', -- 脆骨烤肠(1个)
  '11bdef0c-dd97-5d60-84de-c26f598d25df' -- 孜然猪肉片(50g)
);
