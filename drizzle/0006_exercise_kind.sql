-- Additive: optional exercise type (bodyweight, time). NULL means weight x reps. No row is rewritten.
ALTER TABLE `exercise_catalog` ADD `kind` text;
