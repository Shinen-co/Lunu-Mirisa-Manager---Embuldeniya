-- DEMO menu: placeholder data until the real menu arrives.
-- Prices are in cents (LKR x 100). Remove later with:
--   DELETE FROM menu_items WHERE id LIKE 'demo-%';
--   DELETE FROM menu_categories WHERE id LIKE 'demo-%';

INSERT OR IGNORE INTO menu_categories (id, name, sort_order, active) VALUES
  ('demo-cat-kottu', 'Kottu', 0, 1),
  ('demo-cat-rice', 'Rice and Noodles', 1, 1),
  ('demo-cat-short', 'Short Eats', 2, 1),
  ('demo-cat-drinks', 'Drinks', 3, 1),
  ('demo-cat-dessert', 'Desserts', 4, 1);

INSERT OR IGNORE INTO menu_items (id, category_id, name, price_cents, sold_out, active, sort_order) VALUES
  ('demo-item-01', 'demo-cat-kottu', 'Chicken Kottu', 145000, 0, 1, 0),
  ('demo-item-02', 'demo-cat-kottu', 'Cheese Kottu', 165000, 0, 1, 1),
  ('demo-item-03', 'demo-cat-kottu', 'Egg Kottu', 120000, 0, 1, 2),
  ('demo-item-04', 'demo-cat-kottu', 'Vegetable Kottu', 100000, 0, 1, 3),
  ('demo-item-05', 'demo-cat-kottu', 'Beef Kottu', 160000, 0, 1, 4),
  ('demo-item-06', 'demo-cat-kottu', 'Seafood Kottu', 185000, 0, 1, 5),
  ('demo-item-07', 'demo-cat-rice', 'Chicken Fried Rice', 150000, 0, 1, 0),
  ('demo-item-08', 'demo-cat-rice', 'Egg Fried Rice', 120000, 0, 1, 1),
  ('demo-item-09', 'demo-cat-rice', 'Chicken Noodles', 140000, 0, 1, 2),
  ('demo-item-10', 'demo-cat-short', 'Fish Cutlet', 12000, 0, 1, 0),
  ('demo-item-11', 'demo-cat-short', 'Chicken Roll', 18000, 0, 1, 1),
  ('demo-item-12', 'demo-cat-short', 'Vegetable Roti', 15000, 0, 1, 2),
  ('demo-item-13', 'demo-cat-drinks', 'Coca-Cola', 35000, 0, 1, 0),
  ('demo-item-14', 'demo-cat-drinks', 'Ginger Beer', 40000, 0, 1, 1),
  ('demo-item-15', 'demo-cat-drinks', 'Fresh Lime Juice', 45000, 0, 1, 2),
  ('demo-item-16', 'demo-cat-drinks', 'Iced Milo', 55000, 0, 1, 3),
  ('demo-item-17', 'demo-cat-drinks', 'Water Bottle', 15000, 0, 1, 4),
  ('demo-item-18', 'demo-cat-dessert', 'Watalappan', 45000, 0, 1, 0),
  ('demo-item-19', 'demo-cat-dessert', 'Ice Cream Scoop', 30000, 0, 1, 1);