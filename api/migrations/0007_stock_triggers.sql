-- Custom SQL migration file, put your code below! --
CREATE TRIGGER stock_ledger_no_update BEFORE UPDATE ON stock_movements
BEGIN
  SELECT RAISE(ABORT, 'ledger_locked');
END;
--> statement-breakpoint
CREATE TRIGGER stock_ledger_no_delete BEFORE DELETE ON stock_movements
BEGIN
  SELECT RAISE(ABORT, 'ledger_locked');
END;
--> statement-breakpoint
CREATE TRIGGER stock_ledger_balance AFTER INSERT ON stock_movements
BEGIN
  SELECT RAISE(ABORT, 'stock_negative')
  WHERE (SELECT COALESCE(SUM(qty_delta), 0) FROM stock_movements WHERE item_id = NEW.item_id) < 0;
  SELECT RAISE(ABORT, 'stock_value_negative')
  WHERE (SELECT COALESCE(SUM(value_delta), 0) FROM stock_movements WHERE item_id = NEW.item_id) < 0;
  SELECT RAISE(ABORT, 'stock_value_orphan')
  WHERE (SELECT COALESCE(SUM(qty_delta), 0) FROM stock_movements WHERE item_id = NEW.item_id) = 0
    AND (SELECT COALESCE(SUM(value_delta), 0) FROM stock_movements WHERE item_id = NEW.item_id) <> 0;
END;