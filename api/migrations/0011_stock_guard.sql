-- Custom SQL migration file, put your code below! --
-- Used by the sale engine: a sale writes one entry per ingredient. If any ingredient is
-- short, a row with ok = 0 is attempted here, which the CHECK refuses, and that cancels
-- the whole sale. Nothing is ever stored in this table.
CREATE TABLE stock_guard (
  ok integer NOT NULL CHECK (ok = 1)
);