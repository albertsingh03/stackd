import { readFileSync } from "node:fs";
import { parseExerciseName, clusterNames, similarity, movementKey } from "../lib/catalog-cleanup.ts";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const ex = new Map<string, { id: string; name: string; sets: number }>();
const setups = new Map<string, { label: string; sets: number; exercises: Set<string> }>();
for (const w of d) for (const e of w.exercises) {
  const k = e.catalogId; const cur = ex.get(k) ?? { id: k, name: e.name, sets: 0 }; cur.sets += e.sets.length; ex.set(k, cur);
  if (e.setup) { const key = e.setup.toLowerCase().trim(); const s = setups.get(key) ?? { label: e.setup, sets: 0, exercises: new Set() }; s.sets += e.sets.length; s.exercises.add(e.name); setups.set(key, s); }
}
console.log("EXERCISES -> movement + equipment");
const parsed = [...ex.values()].map(e => ({ ...e, ...parseExerciseName(e.name) }));
for (const p of parsed) console.log(`  ${p.name.padEnd(48)} -> ${p.movement} | ${p.equipment ?? "(none: ask)"}${p.detail ? " | detail: " + p.detail : ""}`);
console.log("EXERCISE DUPLICATE CHECK (same equipment, fuzzy)");
const cl = clusterNames(parsed, p => p.movement, (a, b) => a.equipment === b.equipment);
for (const c of cl) { if (c.merge.length) console.log("  MERGE", c.keep.name, "<-", c.merge.map(m => m.name).join(", ")); if (c.review.length) console.log("  REVIEW", c.keep.name, "~", c.review.map(m => m.name).join(", ")); }
console.log("  (none)".repeat(cl.every(c => !c.merge.length && !c.review.length) ? 1 : 0));
console.log("MACHINE VARIANTS from setup text");
const sl = [...setups.values()];
for (const c of clusterNames(sl, s => s.label)) console.log(`  ${c.keep.label} [${c.keep.sets} sets; ${[...c.keep.exercises].join("; ")}]${c.merge.length ? " MERGE " + c.merge.map(m => m.label).join(", ") : ""}${c.review.length ? " REVIEW " + c.review.map(m => m.label).join(", ") : ""}`);
console.log("movementKey sample:", movementKey("Spider curls"), "|", movementKey("Spider curl"), "| sim dumbell/dumbbell:", similarity("Dumbell", "Dumbbell").toFixed(2));
