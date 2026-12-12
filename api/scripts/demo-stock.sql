-- DEMO ingredients, opening stock and recipes (placeholder data).
-- Quantities are in g / ml / pieces; values are in cents (LKR x 100).
-- Safe to run twice: nothing is added if it already exists.

WITH v(id, name, unit, lvl, qty, val) AS (VALUES
  ('demo-stk-chicken', 'Chicken', 'g', 8000, 30000, 4200000),
  ('demo-stk-beef', 'Beef', 'g', 3000, 10000, 1800000),
  ('demo-stk-fish', 'Fish', 'g', 3000, 10000, 1500000),
  ('demo-stk-prawns', 'Prawns', 'g', 1500, 6000, 1680000),
  ('demo-stk-cuttlefish', 'Cuttlefish', 'g', 1500, 6000, 1320000),
  ('demo-stk-eggs', 'Eggs', 'pcs', 60, 300, 1050000),
  ('demo-stk-kottuRoti', 'Kottu roti', 'pcs', 80, 400, 1200000),
  ('demo-stk-rice', 'Basmati rice', 'g', 10000, 40000, 2400000),
  ('demo-stk-noodles', 'Noodles', 'g', 4000, 15000, 720000),
  ('demo-stk-veg', 'Vegetables', 'g', 8000, 30000, 900000),
  ('demo-stk-cheese', 'Cheese', 'g', 1500, 5000, 1400000),
  ('demo-stk-oil', 'Cooking oil', 'ml', 8000, 30000, 1950000),
  ('demo-stk-spices', 'Spices', 'g', 1000, 5000, 750000),
  ('demo-stk-potatoes', 'Potatoes', 'g', 4000, 15000, 420000),
  ('demo-stk-flour', 'Wheat flour', 'g', 4000, 15000, 330000),
  ('demo-stk-cola', 'Coca-Cola bottles', 'pcs', 24, 120, 1800000),
  ('demo-stk-gingerBeer', 'Ginger beer bottles', 'pcs', 24, 120, 1920000),
  ('demo-stk-water', 'Water bottles', 'pcs', 24, 120, 840000),
  ('demo-stk-limes', 'Limes', 'pcs', 30, 150, 300000),
  ('demo-stk-sugar', 'Sugar', 'g', 3000, 10000, 280000),
  ('demo-stk-milo', 'Milo powder', 'g', 1000, 4000, 960000),
  ('demo-stk-milk', 'Fresh milk', 'ml', 4000, 15000, 495000),
  ('demo-stk-iceCream', 'Ice cream', 'ml', 3000, 10000, 900000),
  ('demo-stk-coconutMilk', 'Coconut milk', 'ml', 2000, 8000, 480000),
  ('demo-stk-jaggery', 'Jaggery', 'g', 1000, 4000, 320000)
)
INSERT INTO stock_items (id, name, unit, reorder_level, active, created_at, delivery_days)
SELECT id, name, unit, lvl, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000, 1
FROM v
WHERE NOT EXISTS (SELECT 1 FROM stock_items s WHERE lower(s.name) = lower(v.name));

WITH v(id, name, unit, lvl, qty, val) AS (VALUES
  ('demo-stk-chicken', 'Chicken', 'g', 8000, 30000, 4200000),
  ('demo-stk-beef', 'Beef', 'g', 3000, 10000, 1800000),
  ('demo-stk-fish', 'Fish', 'g', 3000, 10000, 1500000),
  ('demo-stk-prawns', 'Prawns', 'g', 1500, 6000, 1680000),
  ('demo-stk-cuttlefish', 'Cuttlefish', 'g', 1500, 6000, 1320000),
  ('demo-stk-eggs', 'Eggs', 'pcs', 60, 300, 1050000),
  ('demo-stk-kottuRoti', 'Kottu roti', 'pcs', 80, 400, 1200000),
  ('demo-stk-rice', 'Basmati rice', 'g', 10000, 40000, 2400000),
  ('demo-stk-noodles', 'Noodles', 'g', 4000, 15000, 720000),
  ('demo-stk-veg', 'Vegetables', 'g', 8000, 30000, 900000),
  ('demo-stk-cheese', 'Cheese', 'g', 1500, 5000, 1400000),
  ('demo-stk-oil', 'Cooking oil', 'ml', 8000, 30000, 1950000),
  ('demo-stk-spices', 'Spices', 'g', 1000, 5000, 750000),
  ('demo-stk-potatoes', 'Potatoes', 'g', 4000, 15000, 420000),
  ('demo-stk-flour', 'Wheat flour', 'g', 4000, 15000, 330000),
  ('demo-stk-cola', 'Coca-Cola bottles', 'pcs', 24, 120, 1800000),
  ('demo-stk-gingerBeer', 'Ginger beer bottles', 'pcs', 24, 120, 1920000),
  ('demo-stk-water', 'Water bottles', 'pcs', 24, 120, 840000),
  ('demo-stk-limes', 'Limes', 'pcs', 30, 150, 300000),
  ('demo-stk-sugar', 'Sugar', 'g', 3000, 10000, 280000),
  ('demo-stk-milo', 'Milo powder', 'g', 1000, 4000, 960000),
  ('demo-stk-milk', 'Fresh milk', 'ml', 4000, 15000, 495000),
  ('demo-stk-iceCream', 'Ice cream', 'ml', 3000, 10000, 900000),
  ('demo-stk-coconutMilk', 'Coconut milk', 'ml', 2000, 8000, 480000),
  ('demo-stk-jaggery', 'Jaggery', 'g', 1000, 4000, 320000)
)
INSERT INTO stock_movements
  (item_id, created_at, type, qty_delta, value_delta, note, actor_id, actor_name)
SELECT v.id, CAST(strftime('%s', 'now') AS INTEGER) * 1000, 'opening', v.qty, v.val,
       'Demo data', 'demo', 'Demo data'
FROM v
WHERE EXISTS (SELECT 1 FROM stock_items s WHERE s.id = v.id)
  AND NOT EXISTS (SELECT 1 FROM stock_movements m WHERE m.item_id = v.id);

-- Dishes with sizes: dish, ingredient, Small, Medium, Large
WITH r(dish, ing, s, m, l) AS (VALUES
  ('Chicken Kottu', 'Kottu roti', 1, 2, 3),
  ('Chicken Kottu', 'Chicken', 100, 150, 200),
  ('Chicken Kottu', 'Vegetables', 70, 100, 140),
  ('Chicken Kottu', 'Cooking oil', 20, 30, 40),
  ('Chicken Kottu', 'Spices', 3, 5, 7),
  ('Cheese Kottu', 'Kottu roti', 1, 2, 3),
  ('Cheese Kottu', 'Chicken', 70, 100, 140),
  ('Cheese Kottu', 'Cheese', 30, 50, 70),
  ('Cheese Kottu', 'Vegetables', 70, 100, 140),
  ('Cheese Kottu', 'Eggs', 1, 1, 2),
  ('Cheese Kottu', 'Cooking oil', 20, 30, 40),
  ('Cheese Kottu', 'Spices', 3, 5, 7),
  ('Egg Kottu', 'Kottu roti', 1, 2, 3),
  ('Egg Kottu', 'Eggs', 1, 2, 3),
  ('Egg Kottu', 'Vegetables', 70, 100, 140),
  ('Egg Kottu', 'Cooking oil', 20, 30, 40),
  ('Egg Kottu', 'Spices', 3, 5, 7),
  ('Vegetable Kottu', 'Kottu roti', 1, 2, 3),
  ('Vegetable Kottu', 'Vegetables', 140, 200, 280),
  ('Vegetable Kottu', 'Cooking oil', 20, 30, 40),
  ('Vegetable Kottu', 'Spices', 3, 5, 7),
  ('Beef Kottu', 'Kottu roti', 1, 2, 3),
  ('Beef Kottu', 'Beef', 100, 150, 200),
  ('Beef Kottu', 'Vegetables', 70, 100, 140),
  ('Beef Kottu', 'Cooking oil', 20, 30, 40),
  ('Beef Kottu', 'Spices', 3, 5, 7),
  ('Seafood Kottu', 'Kottu roti', 1, 2, 3),
  ('Seafood Kottu', 'Fish', 40, 60, 80),
  ('Seafood Kottu', 'Prawns', 40, 60, 80),
  ('Seafood Kottu', 'Cuttlefish', 40, 60, 80),
  ('Seafood Kottu', 'Vegetables', 70, 100, 140),
  ('Seafood Kottu', 'Cooking oil', 20, 30, 40),
  ('Seafood Kottu', 'Spices', 3, 5, 7)
)
INSERT INTO recipe_lines (id, item_id, portion_id, stock_item_id, qty)
SELECT lower(hex(randomblob(16))), mi.id, mp.id, si.id,
       CASE mp.name WHEN 'Small' THEN r.s WHEN 'Medium' THEN r.m WHEN 'Large' THEN r.l ELSE r.m END
FROM r
JOIN menu_items mi ON mi.name = r.dish AND mi.active = 1
JOIN menu_portions mp ON mp.item_id = mi.id AND mp.active = 1
JOIN stock_items si ON lower(si.name) = lower(r.ing) AND si.active = 1
WHERE NOT EXISTS (
  SELECT 1 FROM recipe_lines x
  WHERE x.item_id = mi.id AND x.portion_id = mp.id AND x.stock_item_id = si.id
);

-- Dishes without sizes: dish, ingredient, amount
WITH r(dish, ing, q) AS (VALUES
  ('Chicken Fried Rice', 'Basmati rice', 250),
  ('Chicken Fried Rice', 'Chicken', 150),
  ('Chicken Fried Rice', 'Vegetables', 100),
  ('Chicken Fried Rice', 'Eggs', 1),
  ('Chicken Fried Rice', 'Cooking oil', 30),
  ('Chicken Fried Rice', 'Spices', 5),
  ('Egg Fried Rice', 'Basmati rice', 250),
  ('Egg Fried Rice', 'Eggs', 2),
  ('Egg Fried Rice', 'Vegetables', 100),
  ('Egg Fried Rice', 'Cooking oil', 30),
  ('Chicken Noodles', 'Noodles', 200),
  ('Chicken Noodles', 'Chicken', 150),
  ('Chicken Noodles', 'Vegetables', 100),
  ('Chicken Noodles', 'Cooking oil', 30),
  ('Fish Cutlet', 'Fish', 40),
  ('Fish Cutlet', 'Potatoes', 30),
  ('Fish Cutlet', 'Wheat flour', 15),
  ('Fish Cutlet', 'Cooking oil', 20),
  ('Chicken Roll', 'Chicken', 50),
  ('Chicken Roll', 'Wheat flour', 40),
  ('Chicken Roll', 'Vegetables', 20),
  ('Chicken Roll', 'Cooking oil', 20),
  ('Vegetable Roti', 'Wheat flour', 60),
  ('Vegetable Roti', 'Vegetables', 50),
  ('Vegetable Roti', 'Cooking oil', 15),
  ('Coca-Cola', 'Coca-Cola bottles', 1),
  ('Ginger Beer', 'Ginger beer bottles', 1),
  ('Fresh Lime Juice', 'Limes', 2),
  ('Fresh Lime Juice', 'Sugar', 20),
  ('Iced Milo', 'Milo powder', 20),
  ('Iced Milo', 'Fresh milk', 150),
  ('Iced Milo', 'Sugar', 10),
  ('Water Bottle', 'Water bottles', 1),
  ('Watalappan', 'Eggs', 1),
  ('Watalappan', 'Coconut milk', 80),
  ('Watalappan', 'Jaggery', 60),
  ('Ice Cream Scoop', 'Ice cream', 100)
)
INSERT INTO recipe_lines (id, item_id, portion_id, stock_item_id, qty)
SELECT lower(hex(randomblob(16))), mi.id, NULL, si.id, r.q
FROM r
JOIN menu_items mi ON mi.name = r.dish AND mi.active = 1
JOIN stock_items si ON lower(si.name) = lower(r.ing) AND si.active = 1
WHERE NOT EXISTS (SELECT 1 FROM menu_portions p WHERE p.item_id = mi.id AND p.active = 1)
  AND NOT EXISTS (
    SELECT 1 FROM recipe_lines x
    WHERE x.item_id = mi.id AND x.portion_id IS NULL AND x.stock_item_id = si.id
  );