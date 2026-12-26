-- Restore only the Luckin drinks disabled in the preceding migration.
UPDATE "dishes" SET "random_eligible" = true
WHERE "shop_id" = '30b6a11e-0ca5-5878-aec0-5757b13c01d7' AND "id" IN (
  '3f4c20e8-dc97-574c-af83-94a4a304e169',
  'a293e009-5d1e-5526-88d4-0e2d73cff9ba',
  '39816d2d-04a1-55dd-be8c-8598f1935fa6',
  '6a2b1b5b-ecc9-57e4-9bef-6c29e02e3a8b',
  '3e9377c0-c0a7-50d2-9401-2929f98823b4',
  '7e3e5281-a834-514a-83b1-e1d0e8175679',
  'f8f2bb86-5b6e-5767-8a7b-8ccb5cd8448b',
  'c287013d-8ac5-5b37-b6ac-2de0632ce115',
  '0a4886be-0712-55f7-8526-14c4d34b063e',
  '2adeb87c-f585-55e9-92ef-9d82a89a2748',
  'c25ac112-0202-5dcf-8adc-c748a2fc058f',
  '6a4791a3-ceaa-57ad-8433-b76135198520',
  '17ddccaf-2c17-5f41-a00c-c7423a1f29e5',
  'd32286d8-4bed-5aa8-94e9-8415515b5052'
);
