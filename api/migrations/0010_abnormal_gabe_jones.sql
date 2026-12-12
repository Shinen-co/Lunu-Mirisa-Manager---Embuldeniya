CREATE TABLE `recipe_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`portion_id` text,
	`stock_item_id` text NOT NULL,
	`qty` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `menu_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`portion_id`) REFERENCES `menu_portions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`stock_item_id`) REFERENCES `stock_items`(`id`) ON UPDATE no action ON DELETE no action
);
