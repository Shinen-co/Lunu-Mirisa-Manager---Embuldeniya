CREATE TABLE `wastage` (
	`id` text PRIMARY KEY NOT NULL,
	`wasted_on` text NOT NULL,
	`item_id` text NOT NULL,
	`qty` integer NOT NULL,
	`reason` text NOT NULL,
	`note` text,
	`cost_cents` integer NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`created_by_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`voided_at` integer,
	`voided_by_name` text,
	FOREIGN KEY (`item_id`) REFERENCES `stock_items`(`id`) ON UPDATE no action ON DELETE no action
);
