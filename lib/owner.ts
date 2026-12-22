import { env } from "cloudflare:workers";
// Identity comes from the hosting platform's signed-in headers. Owner ids are namespaced strings so another
// sign-in method (e.g. "local:<uuid>" for email/password) can be added later without changing any table.
export const OWNER_ID_HEADER = "oai-authenticated-user-id";
const EMAIL_HEADER = "oai-authenticated-user-email";
// The account allowed to claim pre-account rows is set via the STACKD_LEGACY_CLAIMANT env var at deploy time; never hardcode a real address in source.
const LEGACY_CLAIMANT = "";
type Db = { prepare(q: string): { bind(...v: unknown[]): { first<T>(): Promise<T | null> } }; batch(s: unknown[]): Promise<unknown[]> };
export const unauthorized = () => Response.json({ error: "Sign in with ChatGPT to use Stackd.", signIn: "/signin-with-chatgpt" }, { status: 401, headers: { "Cache-Control": "no-store" } });
export function authenticatedOwner(request: Request): string | null {
  const id = request.headers.get(OWNER_ID_HEADER)?.trim();
  if (!id || id.length > 200 || /[\s]/.test(id)) return null;
  return `chatgpt:${id}`;
}
export async function resolveOwner(request: Request, db: Db): Promise<string | null> {
  const owner = authenticatedOwner(request);
  if (!owner) return null;
  const claimant = ((env as { STACKD_LEGACY_CLAIMANT?: string }).STACKD_LEGACY_CLAIMANT ?? LEGACY_CLAIMANT).toLowerCase();
  if (request.headers.get(EMAIL_HEADER)?.trim().toLowerCase() === claimant) await claimLegacy(db, owner);
  return owner;
}
async function claimLegacy(db: Db, owner: string) {
  const pending = await db.prepare("SELECT (SELECT count(*) FROM workouts WHERE owner_id IS NULL) + (SELECT count(*) FROM machines WHERE owner_id IS NULL) + (SELECT count(*) FROM exercise_catalog WHERE owner_id IS NULL) AS n").bind().first<{ n: number }>();
  if (!pending || pending.n === 0) return;
  const now = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE workouts SET owner_id = ? WHERE owner_id IS NULL").bind(owner),
    db.prepare("UPDATE machines SET owner_id = ? WHERE owner_id IS NULL").bind(owner),
    db.prepare("UPDATE exercise_catalog SET owner_id = ? WHERE owner_id IS NULL").bind(owner),
    db.prepare("INSERT INTO migration_log (at, kind, detail) VALUES (?, 'legacy-claim', ?)").bind(now, JSON.stringify({ owner, rows: pending.n })),
  ]);
}
