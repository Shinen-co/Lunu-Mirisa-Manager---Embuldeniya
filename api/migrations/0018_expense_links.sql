-- Custom SQL migration file, put your code below! --
-- Cancelled expenses keep who cancelled them and why (used by the Expenses page)
ALTER TABLE `expenses` ADD `voided_at` integer;
--> statement-breakpoint
ALTER TABLE `expenses` ADD `voided_by_name` text;
--> statement-breakpoint
ALTER TABLE `expenses` ADD `void_reason` text;
--> statement-breakpoint
CREATE INDEX `expenses_spent_on_idx` ON `expenses` (`spent_on`);
--> statement-breakpoint
-- Every advance already given becomes an expense row (salary payments already have one)
INSERT INTO `expenses`
  (`id`, `spent_on`, `category`, `description`, `amount_cents`, `paid`, `supplier_id`,
   `source_type`, `source_id`, `status`, `created_at`, `created_by_id`, `created_by_name`)
SELECT lower(hex(randomblob(16))), a.`given_on`, 'Salaries',
       'Advance · ' || COALESCE(s.`name`, e.`name`),
       a.`amount_cents`, 1, NULL, 'advance', a.`id`, 'active',
       a.`created_at`, a.`created_by_id`, a.`created_by_name`
FROM `salary_advances` a
JOIN `employees` e ON e.`id` = a.`employee_id`
LEFT JOIN `staff` s ON s.`id` = e.`staff_id`
WHERE a.`status` = 'active'
  AND NOT EXISTS (
    SELECT 1 FROM `expenses` x WHERE x.`source_type` = 'advance' AND x.`source_id` = a.`id`
  );
--> statement-breakpoint
-- From now on, every new advance becomes an expense automatically
CREATE TRIGGER advance_to_expense AFTER INSERT ON salary_advances
WHEN NEW.status = 'active'
BEGIN
  INSERT INTO expenses
    (id, spent_on, category, description, amount_cents, paid, supplier_id,
     source_type, source_id, status, created_at, created_by_id, created_by_name)
  VALUES
    (lower(hex(randomblob(16))), NEW.given_on, 'Salaries',
     'Advance · ' || (SELECT COALESCE(s.name, e.name) FROM employees e
                      LEFT JOIN staff s ON s.id = e.staff_id WHERE e.id = NEW.employee_id),
     NEW.amount_cents, 1, NULL, 'advance', NEW.id, 'active',
     NEW.created_at, NEW.created_by_id, NEW.created_by_name);
END;
--> statement-breakpoint
-- Cancelling an advance cancels its expense too
CREATE TRIGGER advance_void_expense AFTER UPDATE OF status ON salary_advances
WHEN NEW.status = 'void' AND OLD.status = 'active'
BEGIN
  UPDATE expenses
  SET status = 'void', voided_at = NEW.voided_at, voided_by_name = NEW.voided_by_name,
      void_reason = 'Advance cancelled'
  WHERE source_type = 'advance' AND source_id = NEW.id AND status = 'active';
END;