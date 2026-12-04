-- Additive multi-user ownership. Existing rows keep owner_id NULL until the owner signs in and claims them.
-- owner_id is a namespaced text id ("chatgpt:<id>" now; "local:<uuid>" for email/password later), so a new sign-in method needs no further migration.
ALTER TABLE `workouts` ADD `owner_id` text;
--> statement-breakpoint
ALTER TABLE `exercise_catalog` ADD `owner_id` text;
--> statement-breakpoint
ALTER TABLE `machines` ADD `owner_id` text;
--> statement-breakpoint
DROP INDEX `workouts_one_active`;
--> statement-breakpoint
CREATE UNIQUE INDEX `workouts_owner_one_active` ON `workouts` (COALESCE(`owner_id`, ''), `active_slot`);
--> statement-breakpoint
CREATE INDEX `workouts_owner_id_idx` ON `workouts` (`owner_id`, `id`);
--> statement-breakpoint
DROP INDEX `exercise_catalog_name_unique`;
--> statement-breakpoint
CREATE UNIQUE INDEX `exercise_catalog_owner_name_unique` ON `exercise_catalog` (COALESCE(`owner_id`, ''), `normalized_key`);
--> statement-breakpoint
DROP INDEX `machines_gym_name_unique`;
--> statement-breakpoint
CREATE UNIQUE INDEX `machines_owner_gym_name_unique` ON `machines` (COALESCE(`owner_id`, ''), `gym`, `name_key`);
--> statement-breakpoint
CREATE INDEX `machines_owner_idx` ON `machines` (`owner_id`);
