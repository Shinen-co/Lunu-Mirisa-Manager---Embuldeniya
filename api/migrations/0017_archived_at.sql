-- Custom SQL migration file, put your code below! --
ALTER TABLE `employees` ADD `archived_at` integer;
--> statement-breakpoint
UPDATE `employees` SET `archived_at` = CAST(strftime('%s','now') AS INTEGER) * 1000 WHERE `active` = 0;