// Equipment-type parsing and fuzzy matching for the exercise/machine cleanup.
// Pure functions, no I/O, so the migration, the API and the tests share one rule set.
export const EQUIPMENT = ["barbell", "dumbbell", "cable", "machine", "smith", "bodyweight", "band", "kettlebell", "other"] as const;
export type Equipment = typeof EQUIPMENT[number];

const WORDS: Record<string, Equipment> = {
  barbell: "barbell", bb: "barbell", bar: "barbell", ez: "barbell",
  dumbbell: "dumbbell", dumbbells: "dumbbell", dumbell: "dumbbell", dumbel: "dumbbell", db: "dumbbell",
  cable: "cable", cables: "cable", pulley: "cable", rope: "cable",
  machine: "machine", lever: "machine", selectorized: "machine",
  smith: "smith", bodyweight: "bodyweight", band: "band", bands: "band", kettlebell: "kettlebell", kb: "kettlebell",
};
const CABLE_MOVES = /\b(push[\s-]*down|pull[\s-]*down|face[\s-]*pull|cable)\b/i;

export const squash = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** "Incline curl (dumbbell)" -> movement "Incline curl", equipment "dumbbell". Unclear cases return equipment undefined and review true. */
export function parseExerciseName(raw: string): { movement: string; equipment?: Equipment; suggested?: Equipment; detail?: string; review: boolean } {
  const name = raw.trim().replace(/\s+/g, " ");
  const m = name.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  const movement = (m ? m[1] : name).trim();
  const bracket = m ? m[2].trim() : "";
  if (!bracket) {
    // No bracket: only a suggestion (never auto-applied), taken from a word in the name.
    const inline = squash(movement).split(" ").map(w => WORDS[w]).find(Boolean) ?? (CABLE_MOVES.test(movement) ? "cable" as Equipment : undefined);
    return { movement, equipment: undefined, suggested: inline, review: true };
  }
  const tokens = squash(bracket).split(" ");
  const hits = [...new Set(tokens.map(t => WORDS[t]).filter(Boolean) as Equipment[])];
  let equipment: Equipment | undefined = hits.length === 1 ? hits[0] : undefined;
  // "straight bar on machine" for a push-down is a cable station with a straight-bar attachment, not a plate-loaded machine.
  if (hits.includes("machine") && CABLE_MOVES.test(movement + " " + bracket)) equipment = "cable";
  // Rope/bar attachments on a cable movement stay as detail, equipment stays cable.
  const detail = equipment && squash(bracket) !== equipment ? bracket : undefined;
  return { movement, equipment, detail, review: equipment === undefined };
}

export function movementKey(movement: string): string {
  return squash(movement)
    .replace(/\bbicep\b/g, "biceps").replace(/\btricep\b/g, "triceps").replace(/\bdelts\b/g, "delt")
    .replace(/\b(curls|raises|presses|extensions|rows|flies|squats|lifts)\b/g, w => w.slice(0, -1).replace(/(s)$/, ""))
    .replace(/\bpush down\b/g, "pushdown").replace(/\bpull down\b/g, "pulldown").replace(/\bflys?\b/g, "fly")
    .split(" ").filter(Boolean).sort().join(" ");
}

function lev(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
const grams = (s: string) => { const p = `  ${s} `, out = new Set<string>(); for (let i = 0; i < p.length - 2; i++) out.add(p.slice(i, i + 3)); return out; };
/** 0..1. Mixes edit distance with trigram overlap so typos ("dumbell") and word-order changes both score high. */
export function similarity(a: string, b: string): number {
  const x = squash(a), y = squash(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const e = 1 - lev(x, y) / Math.max(x.length, y.length);
  const ga = grams(x), gb = grams(y);
  let shared = 0; ga.forEach(g => { if (gb.has(g)) shared++; });
  const t = (2 * shared) / (ga.size + gb.size);
  return Math.max(e, t * 0.98);
}
export const AUTO_MERGE = 0.9, SUGGEST = 0.72;
export type Cluster<T> = { keep: T; merge: T[]; review: T[] };
/** Group items: >= AUTO_MERGE merges into the first-seen item, SUGGEST..AUTO_MERGE is listed for review only. */
export function clusterNames<T>(items: T[], nameOf: (t: T) => string, sameGroup: (a: T, b: T) => boolean = () => true): Cluster<T>[] {
  const out: Cluster<T>[] = [];
  for (const item of items) {
    let placed = false;
    for (const c of out) {
      if (!sameGroup(c.keep, item)) continue;
      const s = similarity(nameOf(c.keep), nameOf(item));
      if (s >= AUTO_MERGE) { c.merge.push(item); placed = true; break; }
      if (s >= SUGGEST) c.review.push(item);
    }
    if (!placed) out.push({ keep: item, merge: [], review: [] });
  }
  return out;
}
