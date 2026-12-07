"use client";

import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { Camera, Check, ChevronDown, ImagePlus, Plus, Search } from "lucide-react";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { compressPhoto } from "@/lib/private-training-reference";
import { hasPartialSet, hasSetInput } from "@/lib/machine-segments";
import { MachineThumbnail } from "@/components/machine-thumbnail";
import { linkMachineRemote, machineName, saveMachineRemote, useMachineStore, type MachineView, type SaveResult } from "@/lib/machine-store";
import { EQUIPMENT, parseExerciseName, similarity, squash, type Equipment } from "@/lib/catalog-cleanup";
import type { Exercise } from "@/lib/workouts";

type Machine = { id: string; gym: string; name: string };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const equipmentLabel = (e?: string | null) => e ? (e === "smith" ? "Smith machine" : cap(e)) : "";

/** The exercise title, its equipment type, and the machine variant picker. Equipment and machine are separate things. */
export function ExerciseDetails({ exercise, catalogId, equipment, note, knownMachines, suggested, frozen, onSelect, onEquipment, onNote }: {
  exercise: Exercise; catalogId?: string; equipment?: string | null; note?: string | null; knownMachines: string[]; suggested?: Machine; frozen: boolean;
  onSelect: (profile?: Machine) => string | undefined; onEquipment?: (e: Equipment) => Promise<boolean>; onNote?: (note: string) => Promise<boolean>;
}) {
  const { machines, links } = useMachineStore();
  const [sheet, setSheet] = useState<"" | "machine" | "equipment">("");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ name: "", description: "" });
  const [photo, setPhoto] = useState<{ thumb: string; full: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [near, setNear] = useState<SaveResult | null>(null);
  const library = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const parsed = parseExerciseName(exercise.name);
  const eq = equipment ?? parsed.equipment ?? null;
  const partial = hasPartialSet(exercise), logged = hasSetInput(exercise) && !partial;
  const current = exercise.machineId ? machines.find(m => m.id === exercise.machineId) : undefined;
  const variant = current ? machineName(current) : exercise.setup;
  const linkedIds = useMemo(() => new Set([...knownMachines, ...links.filter(l => l.catalogId === catalogId).map(l => l.machineId)]), [knownMachines, links, catalogId]);
  const list = useMemo(() => {
    const q = squash(query);
    const rows = machines.filter(m => !q || squash(m.name + " " + m.gym + " " + m.description).includes(q) || similarity(m.name, query) >= 0.6);
    return rows.sort((a, b) => Number(b.id === suggested?.id) - Number(a.id === suggested?.id) || Number(linkedIds.has(b.id)) - Number(linkedIds.has(a.id)) || a.name.localeCompare(b.name));
  }, [machines, query, suggested, linkedIds]);
  const locked = partial || busy;

  function close() { if (busy) return; setSheet(""); setQuery(""); setAdding(false); setError(""); setNear(null); setPhoto(null); setDraft({ name: "", description: "" }); setNoteDraft(null); }
  async function choose(m?: MachineView | Machine) {
    if (locked || (m && !catalogId)) return;
    if (m && catalogId && !linkedIds.has(m.id)) await linkMachineRemote(catalogId, m.id);
    const result = onSelect(m);
    if (result) { setError(result); return; }
    close();
  }
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0]; e.currentTarget.value = "";
    if (!file) return;
    setBusy(true); setError("");
    try { setPhoto(await compressPhoto(file)); } catch (err) { setError((err instanceof Error ? err.message : "Could not use that photo.") + " You can still save without a photo."); } finally { setBusy(false); }
  }
  async function create(confirmDifferent = false) {
    if (!draft.name.trim() || locked) return;
    setBusy(true); setError("");
    const res = await saveMachineRemote({ name: draft.name, description: draft.description, photo, confirmDifferent });
    setBusy(false);
    if (res.ok) { setNear(null); await choose(res.machine); return; }
    if (res.existing) { setNear(res); return; }
    if (res.suggestions?.length) { setNear(res); return; }
    setError(res.error);
  }
  async function saveNote() { if (noteDraft === null || !onNote) return; setBusy(true); const ok = await onNote(noteDraft); setBusy(false); if (ok) setNoteDraft(null); else setError("Note not saved."); }

  return <>
    <div className="ex-head">
      <div className="ex-title-row"><h2>{parsed.movement}</h2>
        {frozen ? (eq && <span className="chip">{equipmentLabel(eq)}</span>) :
          <button type="button" className={"chip chip-button" + (eq ? "" : " chip-missing")} onClick={() => setSheet("equipment")} aria-label={eq ? `Equipment: ${equipmentLabel(eq)}. Change` : "Add equipment type: barbell, dumbbell, cable, machine and so on"}>{eq ? equipmentLabel(eq) : "+ Equipment type"}</button>}
      </div>
      {frozen
        ? <div className="machine-row machine-row-static"><MachineThumbnail id={exercise.machineId} label={variant} size={40} /><span className="machine-row-text"><small>Machine</small><b>{variant || "No machine"}</b><i>Earlier sets</i></span></div>
        : <div className="machine-row-wrap">
            <MachineThumbnail id={exercise.machineId} label={variant} size={48} onAddPhoto={() => setSheet("machine")} />
            <button type="button" className="machine-row" onClick={() => setSheet("machine")} aria-label={`${parsed.movement} machine${variant ? ": " + variant : ""}. Change`}>
              <span className="machine-row-text"><small>Machine (optional)</small><b>{variant || "None chosen. Tap to pick"}</b></span><ChevronDown size={18} aria-hidden="true" />
            </button>
          </div>}
    </div>

    <Drawer open={sheet === "equipment"} onOpenChange={v => { if (!v) close(); }}>
      <DrawerContent className="sheet"><DrawerHeader><DrawerTitle>Equipment type</DrawerTitle><DrawerDescription>What do you use for {parsed.movement}? Pick one: barbell, dumbbell, cable, machine and so on. A specific machine is chosen separately.</DrawerDescription></DrawerHeader>
        <div className="sheet-body chip-grid">{EQUIPMENT.map(e => <button key={e} type="button" className={"chip-choice" + (e === eq ? " on" : "")} disabled={busy} onClick={async () => { setBusy(true); const ok = onEquipment ? await onEquipment(e) : false; setBusy(false); if (ok) close(); else setError("Could not save. Try again."); }}>{e === eq && <Check size={16} />} {equipmentLabel(e)}</button>)}</div>
        {error && <p role="alert" className="sheet-error">{error}</p>}
      </DrawerContent>
    </Drawer>

    <Drawer open={sheet === "machine"} onOpenChange={v => { if (!v) close(); }}>
      <DrawerContent className="sheet"><DrawerHeader><DrawerTitle>Machine for {parsed.movement}</DrawerTitle><DrawerDescription>{partial ? "Finish or clear the partial set to switch." : logged ? "Changes apply to the next sets only." : "Pick the exact machine or cable setup you are using."}</DrawerDescription></DrawerHeader>
        <div className="sheet-body">
          {!adding && <>
            <label className="sheet-search"><Search size={16} aria-hidden="true" /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search machines" aria-label="Search machines" /></label>
            <div className="sheet-list">
              {list.map(m => <button key={m.id} type="button" className="sheet-row" disabled={locked} aria-pressed={exercise.machineId === m.id} onClick={() => void choose(m)}>
                <span className="sheet-thumb">{m.thumb ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={m.thumb} alt="" width={44} height={44} /> : <Camera size={16} aria-hidden="true" />}</span>
                <span className="sheet-text"><b>{machineName(m)}</b>{m.description && <small>{m.description}</small>}</span>
                {m.id === suggested?.id && <em className="tag">Last used</em>}
                {exercise.machineId === m.id && <Check size={18} aria-label="Selected" />}
              </button>)}
              {!list.length && <p className="sheet-empty">{machines.length ? "No match. Add it as a new machine below." : "No machines yet. Add your first one below."}</p>}
              <button type="button" className="sheet-row" disabled={locked} aria-pressed={!exercise.machineId && !exercise.setup} onClick={() => void choose()}><span className="sheet-thumb">—</span><span className="sheet-text"><b>No machine</b><small>Free weights or not tracked</small></span></button>
            </div>
            <button type="button" className="secondary-button sheet-add" disabled={locked || !catalogId} onClick={() => { setAdding(true); setDraft({ name: query, description: "" }); }}><Plus size={16} /> New machine</button>
            {onNote && catalogId && <label className="sheet-note">Exercise note<textarea maxLength={600} value={noteDraft ?? note ?? ""} onChange={e => setNoteDraft(e.target.value)} placeholder="A cue for next time" />{noteDraft !== null && noteDraft !== (note ?? "") && <button type="button" className="text-button" disabled={busy} onClick={() => void saveNote()}>Save note</button>}</label>}
          </>}
          {adding && <div className="sheet-form">
            <label>Name<input autoFocus value={draft.name} maxLength={80} onChange={e => { setDraft({ ...draft, name: e.target.value }); setNear(null); }} placeholder="e.g. Double cable, close handles" /></label>
            <label>What makes it different (pulleys, grip, stack)<input value={draft.description} maxLength={400} onChange={e => setDraft({ ...draft, description: e.target.value })} placeholder="Optional" /></label>
            <div className="sheet-photo">{photo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={photo.thumb} alt="Selected machine" width={52} height={52} /> : <span className="sheet-thumb"><ImagePlus size={18} /></span>}
              <button type="button" className="text-button" disabled={busy} onClick={() => camera.current?.click()}><Camera size={15} /> Take photo</button>
              <button type="button" className="text-button" disabled={busy} onClick={() => library.current?.click()}>Choose photo</button></div>
            <input ref={camera} hidden type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={pick} />
            <input ref={library} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} />
            {near && !near.ok && (near.existing || near.suggestions) && <div className="sheet-near" role="status"><p>{near.existing ? "This machine already exists:" : "Looks similar to:"}</p>
              {[...(near.existing ? [near.existing] : []), ...(near.suggestions ?? [])].map(s => <button key={s.id} type="button" className="secondary-button" disabled={locked} onClick={() => { const m = machines.find(x => x.id === s.id); if (m) void choose(m); }}>Use “{machineName(s)}”</button>)}
              {!near.existing && <button type="button" className="text-button" disabled={locked} onClick={() => void create(true)}>It is a different machine, create it</button>}</div>}
            <div className="sheet-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => { setAdding(false); setNear(null); }}>Back</button><button type="button" className="primary-button" disabled={busy || !draft.name.trim()} onClick={() => void create()}>{busy ? "Saving…" : "Save and use"}</button></div>
          </div>}
          {error && <p role="alert" className="sheet-error">{error}</p>}
        </div>
      </DrawerContent>
    </Drawer>
  </>;
}
