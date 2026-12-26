"use client";

import { useState } from "react";
import { Check, LoaderCircle, Plus, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GRIP_LABEL, gripSchema, setLabels, isLoggedSet, logEnteredSets, newWorkoutSet, nextSetType, setTypeTag, type Exercise, type Workout } from "@/lib/workouts";
import { machineLabel } from "@/lib/private-training-reference";
import { machineName, useMachineStore } from "@/lib/machine-store";

/** Edit a finished workout: fix weights, reps, sets, the machine used, or the workout name. The previous version is kept in the server's edit log. */
export function EditWorkout({ workout, onSaved, onClose }: { workout: Workout; onSaved: (w: Workout) => void; onClose: () => void }) {
  const { machines } = useMachineStore();
  const [name, setName] = useState(workout.name);
  const [exercises, setExercises] = useState<Exercise[]>(() => workout.exercises.map(e => ({ ...e, sets: e.sets.map(s => ({ ...s })) })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const patchExercise = (id: string, update: (e: Exercise) => Exercise) => setExercises(prev => prev.map(e => e.id === id ? update(e) : e));

  function changeMachine(e: Exercise, machineId: string) {
    patchExercise(e.id, x => {
      if (!machineId) { const { machineId: _m, machineDefault: _d, machineSelectedAt: _s, setup: _u, ...rest } = x; return rest; }
      const m = machines.find(v => v.id === machineId);
      if (!m) return x;
      return { ...x, machineId: m.id, setup: machineLabel(m), machineSelectedAt: Date.now() };
    });
  }

  async function save() {
    if (busy) return;
    const withFlags = logEnteredSets({ ...workout, name: name.trim() || "Workout", exercises });
    const trimmed: Workout = { ...withFlags, exercises: withFlags.exercises.map(e => ({ ...e, sets: e.sets.filter(s => s.done || s.weight.trim() || s.reps.trim()) })).filter(e => e.sets.length > 0) };
    if (!trimmed.exercises.some(e => e.sets.some(s => s.done))) { setError("At least one complete set (weight and reps) must stay logged."); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/workouts", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(trimmed), signal: AbortSignal.timeout(15000) });
      const data = await response.json() as { workout?: Workout; error?: string };
      if (response.status === 200 && data.workout) { onSaved(data.workout); return; }
      setError(data?.error ?? "Not saved. Your edits are still here.");
    } catch { setError("No connection. Your edits are still here."); }
    finally { setBusy(false); }
  }

  return <Dialog open onOpenChange={v => { if (!v && !busy) onClose(); }}>
    <DialogContent className="stackd-dialog detail-dialog edit-dialog">
      <DialogHeader><DialogTitle>Edit saved workout</DialogTitle><DialogDescription>Fix weights, reps, sets, machine or grip. The earlier version is kept on record.</DialogDescription></DialogHeader>
      <label className="edit-name">Workout name<input value={name} maxLength={80} disabled={busy} onChange={e => setName(e.target.value)} /></label>
      <div className="detail-list edit-list">
        {exercises.map(e => <div key={e.id} className="edit-exercise">
          <div className="exercise-title-line"><h3>{e.name}</h3><button type="button" className="icon-button" aria-label={`Remove ${e.name} from this workout`} disabled={busy} onClick={() => setExercises(prev => prev.filter(x => x.id !== e.id))}><X size={15} /></button></div>
          <label className="edit-machine">Machine
            <select value={e.machineId ?? ""} disabled={busy} onChange={ev => changeMachine(e, ev.target.value)} aria-label={`Machine for ${e.name}`}>
              <option value="">{e.machineId ? "No machine" : (e.setup ? `${e.setup} (saved label)` : "No machine")}</option>
              {machines.map(m => <option key={m.id} value={m.id}>{machineName(m)}</option>)}
            </select>
          </label>
          <label className="edit-machine">Grip
            <select value={e.grip ?? ""} disabled={busy} aria-label={`Grip for ${e.name}`} onChange={event => {
              const grip = gripSchema.safeParse(event.currentTarget.value);
              patchExercise(e.id, x => ({ ...x, grip: grip.success ? grip.data : undefined }));
            }}>
              <option value="">Not set</option>
              {gripSchema.options.map(grip => <option key={grip} value={grip}>{GRIP_LABEL[grip]}</option>)}
            </select>
          </label>
          {e.sets.map((s, i) => <div className="edit-set-row" key={s.id}>
            <button type="button" className={`set-number set-type-button set-type-${s.type ?? "normal"}`} disabled={busy} aria-label={`Set ${i + 1} type: ${s.type ?? "normal"}. Tap to change`} onClick={() => { const t = nextSetType(s.type); patchExercise(e.id, x => ({ ...x, sets: x.sets.map(v => v.id === s.id ? { ...v, type: t } : v) })); }}>{setLabels(e.sets)[i]}</button>
            <input aria-label={`${e.name} set ${i + 1} weight in kg`} inputMode="decimal" type="text" autoComplete="off" placeholder="0" value={s.weight} maxLength={10} disabled={busy}
              onChange={ev => { if (/^\d*(\.\d*)?$/.test(ev.target.value) && (ev.target.value === "" || Number(ev.target.value) <= 2000)) patchExercise(e.id, x => ({ ...x, sets: x.sets.map(v => v.id === s.id ? { ...v, weight: ev.target.value } : v) })); }} />
            <span className="muted">kg ×</span>
            <input aria-label={`${e.name} set ${i + 1} reps`} inputMode="numeric" type="text" autoComplete="off" placeholder="0" value={s.reps} maxLength={5} disabled={busy}
              onChange={ev => { if (/^\d*$/.test(ev.target.value) && Number(ev.target.value) <= 86400) patchExercise(e.id, x => ({ ...x, sets: x.sets.map(v => v.id === s.id ? { ...v, reps: ev.target.value } : v) })); }} />
            {!isLoggedSet(s) && (s.weight || s.reps) ? <span className="muted edit-incomplete">incomplete</span> : null}
            <button type="button" className="remove-set" aria-label={`Remove ${e.name} set ${i + 1}`} disabled={busy} onClick={() => patchExercise(e.id, x => ({ ...x, sets: x.sets.filter(v => v.id !== s.id) }))}><X size={13} /></button>
          </div>)}
          {e.sets.length < 30 && <button type="button" className="add-set" disabled={busy} onClick={() => patchExercise(e.id, x => ({ ...x, sets: [...x.sets, newWorkoutSet()] }))}><Plus size={15} /> Add set</button>}
        </div>)}
      </div>
      {error && <p className="sheet-error" role="alert">{error}</p>}
      <div className="sheet-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="primary-button" disabled={busy} onClick={() => void save()}>{busy ? <><LoaderCircle size={16} className="spin" /> Saving…</> : <>Save changes <Check size={16} /></>}</button>
      </div>
    </DialogContent>
  </Dialog>;
}
