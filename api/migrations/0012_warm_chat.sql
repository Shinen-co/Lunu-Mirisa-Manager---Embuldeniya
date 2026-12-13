CREATE TABLE `dining_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`floor_id` text NOT NULL,
	`name` text NOT NULL,
	`seats` integer DEFAULT 4 NOT NULL,
	`x` integer DEFAULT 500 NOT NULL,
	`y` integer DEFAULT 500 NOT NULL,
	`shape` text DEFAULT 'round' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `floors` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`background_file` text,
	`active` integer DEFAULT true NOT NULL
);
