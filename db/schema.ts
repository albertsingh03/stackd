import { sqliteTable, text, integer, uniqueIndex, index } from "drizzle-orm/sqlite-core";
export const workouts = sqliteTable("workouts", {
  id: text("id").primaryKey(), name: text("name").notNull(),
  startedAt: text("started_at").notNull(), completedAt: text("completed_at"),
  activeSlot: integer("active_slot"), revision: integer("revision").notNull(),
  exercises: text("exercises").notNull(),
  timer: text("timer"), ownerId: text("owner_id"),
}, (t) => [index("workouts_started_at").on(t.startedAt, t.id), index("workouts_owner_id_idx").on(t.ownerId, t.id)]); // unique per-owner active slot: raw index workouts_owner_one_active (migration 0005, uses COALESCE)

export const exerciseCatalog = sqliteTable("exercise_catalog", {
  id: text("id").primaryKey(), name: text("name").notNull(),
  normalizedKey: text("normalized_key").notNull(),
  movement: text("movement"), equipment: text("equipment"), note: text("note"), ownerId: text("owner_id"), kind: text("kind"),
}, t => []); // per-owner unique key: raw index exercise_catalog_owner_name_unique (migration 0005)

// Durable UUID retirement, not workout content. Never prune during normal use.
// The custom triggers in migration 0003 atomically record deletion and reject reuse.
export const retiredWorkoutIds = sqliteTable("retired_workout_ids", {
  id: text("id").primaryKey(),
});

export const machines = sqliteTable("machines", {
  id: text("id").primaryKey(), gym: text("gym").notNull().default(""), name: text("name").notNull(), nameKey: text("name_key").notNull(),
  description: text("description").notNull().default(""), notes: text("notes").notNull().default(""),
  photoThumb: text("photo_thumb"), photoFull: text("photo_full"), revision: integer("revision").notNull().default(1),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(), ownerId: text("owner_id"),
}, t => [index("machines_owner_idx").on(t.ownerId)]); // per-owner unique gym+name: raw index machines_owner_gym_name_unique (migration 0005)
export const exerciseMachines = sqliteTable("exercise_machines", { catalogId: text("catalog_id").notNull(), machineId: text("machine_id").notNull() });
export const exerciseAliases = sqliteTable("exercise_aliases", { aliasId: text("alias_id").primaryKey(), catalogId: text("catalog_id").notNull() });
export const migrationLog = sqliteTable("migration_log", { id: integer("id").primaryKey({ autoIncrement: true }), at: text("at").notNull(), kind: text("kind").notNull(), detail: text("detail").notNull() });
export const workoutEditLog = sqliteTable("workout_edit_log", { id: integer("id").primaryKey({ autoIncrement: true }), workoutId: text("workout_id").notNull(), at: text("at").notNull(), revision: integer("revision").notNull(), beforeJson: text("before_json").notNull() });
