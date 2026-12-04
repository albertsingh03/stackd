# Reproducible Stackd tests

## Scope and runtime

`npm test` discovers every `tests/*.test.mts` and `tests/*.test.mjs` file without shell wildcard expansion and runs the Node test runner with the local `tsx` loader. The current suite has **95 tests**, including domain rules, actual API handlers over synthetic SQLite, mounted React components in jsdom, and one real local Miniflare/workerd D1 test. There are no real user records, remote D1 calls, live APIs, browser sessions or deployment actions in this suite. Local D1 uses ephemeral synthetic databases and rejects outbound worker requests. Real Mac/iPhone, browser and hosting acceptance remain separate attended checks.

The verified baseline is **Node 24.22.0 + npm 11.19.1 on macOS arm64**. The suite uses built-in `node:sqlite` (`DatabaseSync`) and `node:module` (`registerHooks`). The latter first appeared in Node 22.15.0 / 23.5.0; use a maintained Node 22.15+ or 24 release that supplies both APIs. Older 22.13 installations can still meet the application's existing engine declaration but cannot run this complete suite. The test runner checks both APIs and prints an actionable error. Other Node versions, operating systems and architectures have not been executed for this candidate. SQLite's experimental warning is expected on the verified version.

The application's `engines.node >=22.13.0`, install helpers, dev/start/build entrypoints and production deployment behavior are unchanged. No Node version manager, global tool or production-engine upgrade is introduced.

## Clean install and run

Start from a source-only checkout containing this `package.json` and `package-lock.json`, with no shared or symlinked `node_modules`. Use your already-installed suitable Node/npm:

```sh
node --version
npm --version
npm --ignore-scripts --cache .sites-runtime/npm-cache run install:ci
npm test
npm run lint
npm run typecheck
npm run build
```

`install:ci` uses the committed lockfile, explicitly includes dev and platform optional dependencies, and disables parent-workspace discovery. The command above forwards npm's `ignore-scripts` policy to its nested `npm ci`; npm still runs the explicitly requested project command. It does **not** run dependency lifecycle hooks. For a direct portable equivalent:

```sh
npm ci --ignore-scripts --include=dev --include=optional --workspaces=false --cache .sites-runtime/npm-cache --registry=https://registry.npmjs.org --no-audit --no-fund
```

Use the official npm registry for a new machine. A clean cache needs network access to fetch the exact locked tarballs; npm checks their lockfile integrity. With an already populated, suitable local cache, add `--offline` to either npm install command. Do not confuse a clean dependency directory with an empty cache: the November 11 verification used a **private copy of an existing npm cache**, offline throughout. No fresh registry retrieval was tested. The private copy, caches, logs, build output and `node_modules` are verification artifacts, not part of the source patch or source archive.

No `STACKD_JSDOM_PATH`, `NODE_PATH`, external project installation or global `tsx` is required. Mounted tests import `jsdom` normally. For controlled verification, remove external module/loader overrides such as `NODE_PATH` and `NODE_OPTIONS` from the invoking environment. `npm test` disables Cloudflare metadata fetching and Wrangler telemetry/log writing in its child process and uses the checkout's normal local state directories.

## Dependency and hook policy

The only new direct dev dependency declarations are exact pins:

- `jsdom` **26.1.0**
- `tsx` **4.22.1**
- `miniflare` **4.20260515.0**

The latter two versions were already locked transitively. `workerd` remains transitively locked to **1.20260515.1**. Adding jsdom introduced 35 package records; every inherited non-root lock record, including application dependencies and existing native-package variants, is unchanged. The jsdom records were seeded from an existing integrity-locked local package lock, then validated and normalized by npm offline. The final lock is standalone; it does not refer to that project or require it at install/run time. There are no `file:` or dependency-symlink additions. The optional jsdom `canvas` peer is not needed by these tests.

Existing packages declare lifecycle hooks, including esbuild variants, workerd, sharp, fsevents and unrs-resolver. **None was required or executed** for the verified macOS arm64 install: the included platform packages and normal runtime binary resolution were sufficient for all tests, lint, typecheck and build. Keep optional dependencies enabled. If another platform fails, inspect the specific missing binary/package and trusted setup step before allowing hooks; do not broadly enable lifecycle scripts or accept a fallback download to hide the problem. No behavior on an untested platform is promised.

## Limits and references

These tests establish local source/dependency reproducibility on the recorded Mac/runtime. They do not establish offline availability of other platform tarballs, empty-cache registry availability, security audit results, remote D1 consistency, hosting migration-runner behavior, full actual-data recovery or physical-device acceptance. Keep all migration and backup gates in [deletion-finality.md](deletion-finality.md).

Primary documentation:

- Node module hooks: https://nodejs.org/api/module.html#moduleregisterhooksoptions
- Node SQLite: https://nodejs.org/api/sqlite.html
- npm clean install and `ignore-scripts`: https://docs.npmjs.com/cli/v11/commands/npm-ci
- npm cache integrity and offline behavior: https://docs.npmjs.com/cli/v11/commands/npm-cache
