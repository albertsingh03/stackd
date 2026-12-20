"use client";

import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { Check, ImagePlus, LoaderCircle, Search, Trash2, X } from "lucide-react";
import { MachineThumbnail } from "@/components/machine-thumbnail";
import { compressPhoto } from "@/lib/private-training-reference";
import { deleteMachineRemote, linkMachineRemote, machineName, saveExistingMachinePhoto, saveMachineRemote, useMachineStore, type MachineView } from "@/lib/machine-store";
import type { CatalogExercise } from "@/lib/exercise-catalog";

type Draft = { name: string; gym: string; description: string };

/** Manage the machine library: rename, describe, photograph, link to exercises, delete unused machines. */
export function MachinesManager({ catalog }: { catalog: CatalogExercise[] }) {
  const { machines, links, ready, error } = useMachineStore();
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const [near, setNear] = useState<Record<string, { id: string; gym: string; name: string }[]>>({});
  const [photoSaved, setPhotoSaved] = useState("");
  const [saving, setSaving] = useState("");
  const [confirmDelete, setConfirmDelete] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);
  const photoTarget = useRef<MachineView | null>(null);
  const catalogName = (id: string) => catalog.find(c => c.id === id)?.name ?? "Exercise no longer in database";

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return machines.filter(m => !q || (m.name + " " + m.gym + " " + m.description).toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  }, [machines, query]);

  const draftFor = (m: MachineView): Draft => drafts[m.id] ?? { name: m.name, gym: m.gym, description: m.description };
  const setDraftFor = (id: string, d: Draft) => setDrafts(prev => ({ ...prev, [id]: d }));
  const dirty = (m: MachineView) => { const d = drafts[m.id]; return !!d && (d.name.trim() !== m.name || d.gym.trim() !== m.gym || d.description !== m.description); };
  const setErr = (id: string, msg: string) => setRowError(p => ({ ...p, [id]: msg }));

  async function save(m: MachineView, confirmDifferent = false) {
    const d = draftFor(m);
    if (!d.name.trim()) { setErr(m.id, "Name is required."); return; }
    setSaving(m.id); setErr(m.id, "");
    const res = await saveMachineRemote({ id: m.id, name: d.name.trim(), gym: d.gym.trim(), description: d.description, notes: m.notes, revision: m.revision, confirmDifferent });
    setSaving("");
    if (res.ok) {
      setDrafts(p => { const n = { ...p }; delete n[m.id]; return n; });
      setNear(p => { const n = { ...p }; delete n[m.id]; return n; });
      return;
    }
    if (res.suggestions?.length && !confirmDifferent) { setNear(p => ({ ...p, [m.id]: res.suggestions! })); setErr(m.id, res.error); return; }
    setNear(p => { const n = { ...p }; delete n[m.id]; return n; });
    setErr(m.id, res.error);
  }

  async function remove(m: MachineView) {
    setSaving(m.id); setErr(m.id, "");
    const err = await deleteMachineRemote(m.id);
    setSaving(""); setConfirmDelete("");
    if (err) setErr(m.id, err);
  }

  async function unlink(catalogId: string, machineId: string) {
    setSaving(machineId);
    const ok = await linkMachineRemote(catalogId, machineId, "unlink");
    setSaving("");
    if (!ok) setErr(machineId, "Could not remove the link. Try again.");
  }

  async function pickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0]; e.currentTarget.value = "";
    const m = photoTarget.current; photoTarget.current = null;
    if (!file || !m) return;
    setSaving(m.id); setErr(m.id, ""); setPhotoSaved("");
    try {
      const photo = await compressPhoto(file);
      const res = await saveExistingMachinePhoto(m, photo);
      if (!res.ok) setErr(m.id, res.error);
      else setPhotoSaved(m.id);
    } catch (err) { setErr(m.id, err instanceof Error ? err.message : "Could not use that photo."); }
    finally { setSaving(""); }
  }

  if (!ready && !machines.length) return <div className="panel empty"><LoaderCircle className="spin" size={30} /><h2>Loading your machines…</h2>{error && <p>{error}</p>}</div>;
  return <div className="machines-panel">
    <label className="sheet-search machines-search"><Search size={16} aria-hidden="true" /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search machines" aria-label="Search machines" /></label>
    {!machines.length && <div className="panel empty compact"><ImagePlus size={30} /><h2>No machines yet.</h2><p>Machines are added from the workout screen: open an exercise, tap the machine row, then New machine.</p></div>}
    {!!machines.length && !list.length && <p className="sheet-empty">No machine matches that search.</p>}
    <div className="machine-list">
      {list.map(m => {
        const d = draftFor(m);
        const linked = links.filter(l => l.machineId === m.id);
        return <article className="machine-card" key={m.id}>
          <div className="machine-card-top">
            <MachineThumbnail id={m.id} label={machineName(m)} size={56} onAddPhoto={() => { photoTarget.current = m; photoInput.current?.click(); }} />
            <div className="machine-fields">
              <label>Name<input value={d.name} maxLength={80} disabled={saving === m.id} onChange={e => setDraftFor(m.id, { ...d, name: e.target.value })} aria-label={`Name of ${machineName(m)}`} /></label>
              <label>Gym or location <span className="muted">(optional)</span><input value={d.gym} maxLength={80} disabled={saving === m.id} onChange={e => setDraftFor(m.id, { ...d, gym: e.target.value })} aria-label={`Gym of ${machineName(m)}`} /></label>
            </div>
            {saving === m.id && <LoaderCircle className="spin" size={20} aria-label="Saving" />}
          </div>
          <label className="machine-desc">Description <span className="muted">(weight stacks, seat settings, quirks)</span>
            <textarea value={d.description} maxLength={600} rows={2} disabled={saving === m.id} onChange={e => setDraftFor(m.id, { ...d, description: e.target.value })} aria-label={`Description of ${machineName(m)}`} />
          </label>
          {!!linked.length && <div className="machine-links">{linked.map(l => <span className="linked-chip" key={l.catalogId}>{catalogName(l.catalogId)}<button type="button" aria-label={`Unlink ${catalogName(l.catalogId)} from ${machineName(m)}`} disabled={saving === m.id} onClick={() => void unlink(l.catalogId, m.id)}><X size={13} /></button></span>)}</div>}
          {near[m.id]?.length ? <p className="sheet-error" role="alert">Similar machines exist: {near[m.id].map(s => machineName(s)).join(", ")}. <button type="button" className="text-button" disabled={saving === m.id} onClick={() => void save(m, true)}>Keep both, save anyway</button></p> : null}
          {rowError[m.id] && !near[m.id]?.length ? <p className="sheet-error" role="alert">{rowError[m.id]}</p> : null}
          {photoSaved === m.id && <p role="status" className="machine-save-hint">Photo saved.</p>}
          <div className="machine-card-actions">
            <button type="button" className="text-button" disabled={!!saving} onClick={() => { photoTarget.current = m; photoInput.current?.click(); }}>{m.hasPhoto ? "Replace photo" : "Add photo"}</button>
            {dirty(m) && <>
              <button type="button" className="primary-button" disabled={saving === m.id} onClick={() => void save(m)}>{saving === m.id ? "Saving…" : "Save changes"}<Check size={16} /></button>
              <button type="button" className="text-button muted" disabled={saving === m.id} onClick={() => { setDrafts(p => { const n = { ...p }; delete n[m.id]; return n; }); setErr(m.id, ""); setNear(p => { const n = { ...p }; delete n[m.id]; return n; }); }}>Discard</button>
            </>}
            {confirmDelete === m.id
              ? <><span className="muted">Delete this machine?</span><button type="button" className="text-button danger" disabled={saving === m.id} onClick={() => void remove(m)}>Yes, delete</button><button type="button" className="text-button muted" onClick={() => setConfirmDelete("")}>Keep it</button></>
              : <button type="button" className="text-button danger machine-delete" disabled={saving === m.id} onClick={() => setConfirmDelete(m.id)}><Trash2 size={14} />Delete</button>}
          </div>
        </article>;
      })}
    </div>
    <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-hidden="true" tabIndex={-1} onChange={e => void pickPhoto(e)} />
  </div>;
}
