-- Additive only: no existing table or row is rewritten or dropped.
CREATE TABLE `machines` (
	`id` text PRIMARY KEY NOT NULL,
	`gym` text DEFAULT '' NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`photo_thumb` text,
	`photo_full` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `machines_gym_name_unique` ON `machines` (`gym`, `name_key`);
--> statement-breakpoint
CREATE TABLE `exercise_machines` (
	`catalog_id` text NOT NULL,
	`machine_id` text NOT NULL,
	PRIMARY KEY (`catalog_id`, `machine_id`)
);
--> statement-breakpoint
ALTER TABLE `exercise_catalog` ADD `movement` text;
--> statement-breakpoint
ALTER TABLE `exercise_catalog` ADD `equipment` text;
--> statement-breakpoint
ALTER TABLE `exercise_catalog` ADD `note` text;
--> statement-breakpoint
-- Old catalog ids that were merged into another exercise keep resolving, so history never loses its link.
CREATE TABLE `exercise_aliases` (
	`alias_id` text PRIMARY KEY NOT NULL,
	`catalog_id` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `migration_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` text NOT NULL,
	`kind` text NOT NULL,
	`detail` text NOT NULL
);
--> statement-breakpoint
-- Keeps the version of a finished workout from before each edit, so a mistaken correction can be undone.
CREATE TABLE `workout_edit_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workout_id` text NOT NULL,
	`at` text NOT NULL,
	`revision` integer NOT NULL,
	`before_json` text NOT NULL
);
