CREATE TABLE `retired_workout_ids` (
	`id` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
-- Fail a contradictory restore in either insertion order. A real AFTER DELETE
-- sees no live row, so this guard does not interfere with normal retirement.
CREATE TRIGGER `retired_workout_ids_reject_live_insert`
BEFORE INSERT ON `retired_workout_ids`
WHEN EXISTS (SELECT 1 FROM `workouts` WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'STACKD_WORKOUT_ID_STILL_LIVE');
END;
--> statement-breakpoint
-- Custom SQL: Drizzle's schema snapshot does not model these triggers.
-- Retire only identities actually deleted after this migration. Historical
-- absent IDs cannot be recovered. The trigger and DELETE are one statement:
-- failure to record retirement aborts deletion, never a separate best effort.
CREATE TRIGGER `workouts_retire_id_after_delete`
AFTER DELETE ON `workouts`
BEGIN
  INSERT INTO `retired_workout_ids` (`id`) VALUES (OLD.id)
  ON CONFLICT(id) DO NOTHING;
END;
--> statement-breakpoint
-- Protect all writers, including older server code, without a racy preflight.
CREATE TRIGGER `workouts_reject_retired_id_insert`
BEFORE INSERT ON `workouts`
WHEN EXISTS (SELECT 1 FROM `retired_workout_ids` WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'STACKD_WORKOUT_ID_RETIRED');
END;
--> statement-breakpoint
-- A direct SQL restore/rename must not sidestep the INSERT guard.
CREATE TRIGGER `workouts_reject_retired_id_update`
BEFORE UPDATE OF id ON `workouts`
WHEN EXISTS (SELECT 1 FROM `retired_workout_ids` WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'STACKD_WORKOUT_ID_RETIRED');
END;
