-- DEMO floors and tables (placeholder). Positions are 0-1000 across the picture.
INSERT OR IGNORE INTO floors (id, name, sort_order, background_file, active) VALUES
  ('demo-floor-1', 'Ground floor', 0, NULL, 1),
  ('demo-floor-2', 'Upstairs', 1, NULL, 1);

INSERT OR IGNORE INTO dining_tables (id, floor_id, name, seats, x, y, shape, active) VALUES
  ('demo-tbl-01', 'demo-floor-1', '1', 2, 150, 280, 'round', 1),
  ('demo-tbl-02', 'demo-floor-1', '2', 4, 350, 280, 'square', 1),
  ('demo-tbl-03', 'demo-floor-1', '3', 4, 550, 280, 'square', 1),
  ('demo-tbl-04', 'demo-floor-1', '4', 6, 780, 280, 'wide', 1),
  ('demo-tbl-05', 'demo-floor-1', '5', 2, 150, 640, 'round', 1),
  ('demo-tbl-06', 'demo-floor-1', '6', 4, 350, 640, 'square', 1),
  ('demo-tbl-07', 'demo-floor-1', '7', 4, 550, 640, 'square', 1),
  ('demo-tbl-08', 'demo-floor-1', '8', 6, 780, 640, 'wide', 1),
  ('demo-tbl-09', 'demo-floor-2', '9', 2, 150, 280, 'round', 1),
  ('demo-tbl-10', 'demo-floor-2', '10', 4, 350, 280, 'square', 1),
  ('demo-tbl-11', 'demo-floor-2', '11', 4, 550, 280, 'square', 1),
  ('demo-tbl-12', 'demo-floor-2', '12', 6, 780, 280, 'wide', 1),
  ('demo-tbl-13', 'demo-floor-2', '13', 2, 150, 640, 'round', 1),
  ('demo-tbl-14', 'demo-floor-2', '14', 4, 350, 640, 'square', 1),
  ('demo-tbl-15', 'demo-floor-2', '15', 4, 550, 640, 'square', 1);