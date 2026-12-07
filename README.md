# Stackd

A mobile-first workout log for the gym floor. Enter weight and reps, and the set is logged with history and per-exercise progress tracking.

## The problem

Gym apps ask for too much tapping between sets. The useful loop is short: pick the machine or exercise, type the numbers from the plate stack, move on. Anything slower and people stop logging, which kills the history that makes logging worth it.

## Approach

- One card per exercise. Big touch targets, no nested menus, everything reachable one-handed.
- Set entry is weight plus reps (or seconds for timed work). Set types like warmup, drop and failure are flags, not separate forms.
- Exercise kinds cover weighted sets, bodyweight, timed sets, and weight-times-time work such as farmer's carries, with automatic kind detection from the exercise name.
- Per-exercise progress charts and full history, computed from the logged sets.
- Machine photos so an unfamiliar gym is still quick to navigate.

## Engineering notes

- TypeScript web app, React on the front, Cloudflare Workers and D1 on the back.
- Every row is scoped to the signed-in account (`owner_id` on each table, filtered in every query). Isolation is covered by `tests/multi-user-isolation.test.mjs`.
- Schema changes ship as numbered Drizzle migrations; existing logs are never rewritten.
- Deploys ship as a verbatim file set with a SHA-256 manifest that is verified file by file after upload.

## Results

- Full logging loop (open, log a set, see history) runs in a few seconds per set.
- Automated tests cover catalog matching, exercise kinds, set numbering, ownership isolation and migrations.

## Status

Personal-use app in active development. The deployed instance is separate from this repository; pushing here does not deploy. Sign-in for the live site is provided by its hosting platform, and the legacy-data claimant is set through the `STACKD_LEGACY_CLAIMANT` environment variable, never in source.
