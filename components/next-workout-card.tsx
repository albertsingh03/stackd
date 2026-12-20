"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Dumbbell, Minus, Moon, Plus, SlidersHorizontal } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { coachFocusOptions, normalizedCoachFocus, recommendNextWorkout, type CoachFocus, type CoachMove, type CoachPlan } from "@/lib/next-workout";
import type { CatalogExercise } from "@/lib/exercise-catalog";
import type { Routine } from "@/lib/routines";
import type { Workout } from "@/lib/workouts";

type PlanDraft = { plan: CoachPlan; title: string; rows: { move: CoachMove; include: boolean }[] };
export function NextWorkoutCard({ history, routines, catalog, catalogReady, owner, onStart }: {
  history: readonly Workout[];
  routines: readonly Routine[];
  catalog: readonly CatalogExercise[];
  catalogReady: boolean;
  owner?: string;
  onStart: (title: string, moves: CoachMove[]) => boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  const storageKey = `stackd.coach-focus.v1:${owner?.trim().toLowerCase() || "local"}`;
  const [focusSelection, setFocusSelection] = useState<{ key: string; values: CoachFocus[] }>({ key: "", values: [] });
  const [focusDraft, setFocusDraft] = useState<CoachFocus[] | null>(null);
  const [sessionOnly, setSessionOnly] = useState(false);
  useEffect(() => {
    try { setFocusSelection({ key: storageKey, values: normalizedCoachFocus(JSON.parse(localStorage.getItem(storageKey) ?? "[]")) }); }
    catch { setFocusSelection({ key: storageKey, values: [] }); }
  }, [storageKey]);
  const focusAreas = focusSelection.values;
  const saveFocus = (values: CoachFocus[]) => {
    const next = normalizedCoachFocus(values);
    setFocusSelection({ key: storageKey, values: next });
    try { localStorage.setItem(storageKey, JSON.stringify(next)); setSessionOnly(false); } catch { setSessionOnly(true); }
    setFocusDraft(null);
    setRest(false);
  };
  const [rest, setRest] = useState(false);
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const update = () => { if (!document.hidden) setNow(Date.now()); };
    const timer = window.setInterval(update, 60_000);
    document.addEventListener("visibilitychange", update);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, []);
  const availability = useMemo(() => catalogReady && focusSelection.key === storageKey ? recommendNextWorkout({ history, routines, catalog, now, focusAreas }) : null, [history, routines, catalog, catalogReady, now, focusAreas, focusSelection.key, storageKey]);
  const suggestion = availability?.recommendation;
  // Keep the first-run Workout controls where they are; the coach appears once there is a log to use.
  if (!history.length || !availability) return null;

  const open = (plan: CoachPlan) => {
    setError("");
    setDraft({ plan, title: plan.title, rows: plan.moves.map(move => ({ move, include: true })) });
  };
  const update = (key: string, edit: (r: PlanDraft["rows"][number]) => PlanDraft["rows"][number]) =>
    setDraft(prev => prev && ({ ...prev, rows: prev.rows.map(r => r.move.key === key ? edit(r) : r) }));
  const activeRows = (draft?.rows ?? []).filter(r => r.include);
  const shortDiffers = !!suggestion && (suggestion.plan.moves.length !== suggestion.shortPlan.moves.length || suggestion.plan.moves.some((m,i) => m.slots !== suggestion.shortPlan.moves[i]?.slots));
  return <>
    <section className="coach-card" aria-labelledby="coach-title">
      <div className="coach-card-top"><div className="coach-kicker"><Dumbbell size={16} aria-hidden="true" /><h2 id="coach-title">Next workout</h2></div>
        <button type="button" className="coach-focus-button" onClick={() => setFocusDraft([...focusAreas])} aria-label="Edit workout focus"><SlidersHorizontal size={15} aria-hidden="true" /> Focus</button>
      </div>
      <p className="coach-focus-summary">{focusAreas.length ? `Priority: ${focusAreas.join(", ")}` : "Focus: Balanced"}{sessionOnly && " (this visit only)"}</p>
      {!suggestion ? <p className="coach-copy">{availability.reason === "no-history"
        ? "Log a recent workout to get a suggestion. You can still start any routine below."
        : "There aren't enough tagged sets in your recent log for a useful suggestion. Start any routine below."}</p> : rest ? <>
        <h3>Rest today</h3><p className="coach-copy">No workout was started or logged. Come back whenever you want to train.</p>
        <button type="button" className="secondary-button" onClick={() => setRest(false)}>Back to suggestion</button>
      </> : <>
        <h3>{suggestion.recent ? "A rest day is an option" : suggestion.plan.title}</h3>
        <p className="coach-copy">{suggestion.recent ? "Your log shows recent work for some of the same muscles. You can rest or review the plan if you feel ready." : suggestion.detail}</p>
        {focusAreas.length > 0 && !suggestion.matchesPriority && <p className="coach-foot">This suggestion is outside your focus. Plans still use your recent log and familiar exercises.</p>}
        <ul className="coach-tags" aria-label="Main muscle groups">{suggestion.focus.map(m => <li key={m}>{m}</li>)}</ul>
        <div className="coach-actions">
          <button type="button" className="primary-button" onClick={() => open(suggestion.plan)}>Review plan <ArrowRight size={17} aria-hidden="true" /></button>
          {shortDiffers && <button type="button" className="secondary-button" onClick={() => open(suggestion.shortPlan)}>Shorter plan</button>}
          <button type="button" className="coach-rest" onClick={() => setRest(true)}><Moon size={14} aria-hidden="true" /> Rest today</button>
        </div>
        <p className="coach-foot">Based on logged sets, not a recovery score.</p>
      </>}
    </section>
    <Dialog open={focusDraft !== null} onOpenChange={open => { if (!open) setFocusDraft(null); }}>
      {focusDraft !== null && <DialogContent className="stackd-dialog coach-dialog" aria-label="Workout focus">
        <DialogHeader><DialogTitle>Workout focus</DialogTitle><DialogDescription>Pick areas to prioritise. Leave them all off for balanced suggestions. Stackd still considers what you trained recently.</DialogDescription></DialogHeader>
        <fieldset className="coach-focus-options" aria-label="Priority areas">{coachFocusOptions.map(area => <label key={area} className="coach-focus-choice">
          <input type="checkbox" checked={focusDraft.includes(area)} onChange={e => { const checked = e.target.checked; setFocusDraft(prev => prev && (checked ? [...prev, area] : prev.filter(x => x !== area))); }} /><span>{area}{area === "arms" && <small>Biceps, triceps and forearms</small>}</span>
        </label>)}</fieldset>
        <div className="coach-dialog-footer"><span>Saved in this browser.</span><button type="button" className="primary-button" onClick={() => saveFocus(focusDraft)}>Save focus</button></div>
      </DialogContent>}
    </Dialog>
    <Dialog open={!!draft} onOpenChange={open => { if (!open) setDraft(null); }}>
      {draft && <DialogContent className="stackd-dialog coach-dialog" aria-label="Review next workout plan">
        <DialogHeader><DialogTitle>Review your plan</DialogTitle><DialogDescription>Change the name, skip moves or adjust planned set rows. No weights, reps or machine choices carry across.</DialogDescription></DialogHeader>
        <label className="coach-plan-name">Plan name<input value={draft.title} maxLength={80} onChange={e => { const title = e.target.value; setDraft(prev => prev && ({ ...prev, title })); }} /></label>
        <ul className="coach-plan-list">{draft.rows.map(({ move, include }) => <li key={move.key}>
          <label className="coach-plan-exercise"><input type="checkbox" checked={include} onChange={e => { const checked = e.target.checked; update(move.key, r => ({ ...r, include: checked })); }} /><span>{move.name}<small>{move.primary.length ? move.primary.join(", ") : "Not muscle-tagged yet"}</small></span></label>
          <div className="coach-stepper" aria-label={`Planned sets for ${move.name}`}>
            <button type="button" aria-label={`Fewer sets for ${move.name}`} disabled={!include || move.slots <= 1} onClick={() => update(move.key, r => ({ ...r, move: { ...r.move, slots: r.move.slots - 1 } }))}><Minus size={14} aria-hidden="true" /></button>
            <span aria-live="polite">{move.slots}</span>
            <button type="button" aria-label={`More sets for ${move.name}`} disabled={!include || move.slots >= 4} onClick={() => update(move.key, r => ({ ...r, move: { ...r.move, slots: r.move.slots + 1 } }))}><Plus size={14} aria-hidden="true" /></button>
          </div>
        </li>)}</ul>
        {error && <p role="alert" className="sheet-error">{error}</p>}
        <div className="coach-dialog-footer"><span>{activeRows.length} {activeRows.length === 1 ? "exercise" : "exercises"} · {activeRows.reduce((total,r) => total + r.move.slots, 0)} planned sets</span><button type="button" className="primary-button" disabled={!activeRows.length} onClick={() => {
          if (!onStart(draft.title.trim() || draft.plan.title, activeRows.map(r => r.move))) { setError("Could not start this plan. Finish the current session or reopen the plan and try again."); return; }
          setDraft(null);
        }}>Start workout <ArrowRight size={17} aria-hidden="true" /></button></div>
      </DialogContent>}
    </Dialog>
  </>;
}
