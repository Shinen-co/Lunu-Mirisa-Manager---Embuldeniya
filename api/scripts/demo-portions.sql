-- DEMO sizes for the kottu dishes (placeholder data)
INSERT OR IGNORE INTO menu_portions (id, item_id, name, price_cents, sort_order, active)
SELECT 'demo-por-' || id || '-s', id, 'Small',
       CAST(price_cents * 0.8 / 5000 AS INTEGER) * 5000, 0, 1
FROM menu_items WHERE category_id = 'demo-cat-kottu';

INSERT OR IGNORE INTO menu_portions (id, item_id, name, price_cents, sort_order, active)
SELECT 'demo-por-' || id || '-m', id, 'Medium', price_cents, 1, 1
FROM menu_items WHERE category_id = 'demo-cat-kottu';

INSERT OR IGNORE INTO menu_portions (id, item_id, name, price_cents, sort_order, active)
SELECT 'demo-por-' || id || '-l', id, 'Large',
       CAST(price_cents * 1.3 / 5000 AS INTEGER) * 5000, 2, 1
FROM menu_items WHERE category_id = 'demo-cat-kottu';

-- The dish's own price follows its lowest size
UPDATE menu_items
SET price_cents = (SELECT MIN(price_cents) FROM menu_portions
                   WHERE item_id = menu_items.id AND active = 1)
WHERE id IN (SELECT item_id FROM menu_portions);