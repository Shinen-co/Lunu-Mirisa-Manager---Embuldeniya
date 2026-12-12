CREATE TABLE `stock_items` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`unit` text NOT NULL,
	`category` text,
	`reorder_level` integer DEFAULT 0 NOT NULL,
	`order_up_to` integer,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stock_movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`type` text NOT NULL,
	`qty_delta` integer NOT NULL,
	`value_delta` integer NOT NULL,
	`note` text,
	`ref_type` text,
	`ref_id` text,
	`ref_key` text,
	`actor_id` text NOT NULL,
	`actor_name` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `stock_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stock_movements_ref_key_unique` ON `stock_movements` (`ref_key`);--> statement-breakpoint
CREATE INDEX `stock_movements_item_idx` ON `stock_movements` (`item_id`,`id`);