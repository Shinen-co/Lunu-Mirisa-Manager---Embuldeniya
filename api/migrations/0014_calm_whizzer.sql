CREATE TABLE `employee_work` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`worked_on` text NOT NULL,
	`qty_x100` integer NOT NULL,
	`created_at` integer NOT NULL,
	`created_by_name` text NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `employee_work_one_per_day` ON `employee_work` (`employee_id`,`worked_on`);--> statement-breakpoint
CREATE TABLE `employees` (
	`id` text PRIMARY KEY NOT NULL,
	`staff_id` text,
	`name` text NOT NULL,
	`job_title` text,
	`phone` text,
	`pay_type` text DEFAULT 'monthly' NOT NULL,
	`rate_cents` integer DEFAULT 0 NOT NULL,
	`start_date` text,
	`note` text,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `employees_staff_id_unique` ON `employees` (`staff_id`);--> statement-breakpoint
CREATE TABLE `salary_advances` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`given_on` text NOT NULL,
	`for_month` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`note` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`created_by_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`voided_at` integer,
	`voided_by_name` text,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `salary_advances_month_idx` ON `salary_advances` (`for_month`,`employee_id`);--> statement-breakpoint
CREATE TABLE `salary_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`month` text NOT NULL,
	`paid_on` text NOT NULL,
	`earned_cents` integer NOT NULL,
	`adjustment_cents` integer DEFAULT 0 NOT NULL,
	`advances_cents` integer DEFAULT 0 NOT NULL,
	`net_cents` integer NOT NULL,
	`method` text DEFAULT 'cash' NOT NULL,
	`note` text,
	`expense_id` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`created_by_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`voided_at` integer,
	`voided_by_name` text,
	`void_reason` text,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `salary_payments_one_per_month` ON `salary_payments` (`employee_id`,`month`) WHERE "salary_payments"."status" = 'active';