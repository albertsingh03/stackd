import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import * as module from "node:module";
import { projectRoot } from "./sites-env.mjs";

// The full synthetic suite uses newer Node APIs than the application minimum.
// Keep production engines/install/deploy behavior unchanged; fail clearly here.
let sqlite;
try {
  sqlite = await import("node:sqlite");
} catch {
  // Report one actionable message for runtimes without this built-in module.
}
if (typeof module.registerHooks !== "function" || typeof sqlite?.DatabaseSync !== "function") {
  console.error("Stackd tests require node:sqlite and module.registerHooks. Use Node 22.15+ or a current Node 24 release (verified: 24.22.0). The application engine requirement is unchanged.");
  process.exit(1);
}

// Enumerate explicitly instead of relying on POSIX shell wildcard expansion.
const files = readdirSync(new URL("../tests/", import.meta.url))
  .filter(name => /\.test\.m(?:ts|js)$/.test(name)).sort()
  .map(name => `tests/${name}`);
if (!files.length) throw new Error("No Stackd tests found.");
const result = spawnSync(process.execPath, ["--import", "tsx", "--test", "--test-reporter=tap", ...files], {
  cwd: projectRoot,
  stdio: "inherit",
  env: {
    ...process.env,
    CLOUDFLARE_CF_FETCH_ENABLED: "false",
    WRANGLER_SEND_METRICS: "false",
    WRANGLER_WRITE_LOGS: "false",
  },
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
