CREATE TABLE `order_counters` (
	`day` text NOT NULL,
	`type` text NOT NULL,
	`n` integer NOT NULL,
	PRIMARY KEY(`day`, `type`)
);
--> statement-breakpoint
CREATE TABLE `order_items` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`item_id` text NOT NULL,
	`portion_id` text,
	`name` text NOT NULL,
	`unit_price_cents` integer NOT NULL,
	`qty` integer NOT NULL,
	`note` text,
	`status` text DEFAULT 'new' NOT NULL,
	`round` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`seen_at` integer,
	`preparing_at` integer,
	`ready_at` integer,
	`ready_ack_at` integer,
	`served_at` integer,
	`cancelled_at` integer,
	`cancelled_by_name` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `menu_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`portion_id`) REFERENCES `menu_portions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `order_items_order_idx` ON `order_items` (`order_id`);--> statement-breakpoint
CREATE INDEX `order_items_status_idx` ON `order_items` (`status`);--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`branch_id` text,
	`type` text NOT NULL,
	`day` text NOT NULL,
	`number` integer,
	`table_id` text,
	`waiter_id` text,
	`waiter_name` text,
	`phone_last3` text,
	`status` text DEFAULT 'open' NOT NULL,
	`note` text,
	`total_cents` integer DEFAULT 0 NOT NULL,
	`payment_method` text,
	`created_at` integer NOT NULL,
	`created_by_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`bill_requested_at` integer,
	`bill_printed_at` integer,
	`paid_at` integer,
	`paid_by_name` text,
	`closed_at` integer,
	FOREIGN KEY (`table_id`) REFERENCES `dining_tables`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`waiter_id`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `orders_day_idx` ON `orders` (`day`);--> statement-breakpoint
CREATE INDEX `orders_status_idx` ON `orders` (`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `orders_one_live_per_table` ON `orders` (`table_id`) WHERE "orders"."table_id" IS NOT NULL AND "orders"."status" IN ('open','bill_requested','paid');