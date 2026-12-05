"use client";
import { useState } from "react";
import { GripVertical, Plus, Trash2, X } from "lucide-react";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { pressToSort } from "@/lib/sort-drag";
import type { Routine, RoutineExercise } from "@/lib/routines";

type Props = {
  open: boolean; onClose: () => void; routines: Routine[]; catalogNames: string[];
  /** Exercises the routine would start with when it has no saved edit (last session or starter list). */
  defaultFor: (id: string) => string[];
  onSave: (id: string, name: string, exercises: RoutineExercise[]) => void;
  onReset: (id: string) => void; onDelete: (id: string) => void; onCreate: (name: string) => string;
};

export function RoutineEditor({ open, onClose, routines, catalogNames, defaultFor, onSave, onReset, onDelete, onCreate }: Props) {
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [items, setItems] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [newName, setNewName] = useState("");
  const r = routines.find(x => x.id === editId);
  function openRoutine(x: Routine) { setEditId(x.id); setName(x.name); setItems(x.edited ? x.exercises.map(e => e.name) : defaultFor(x.id)); setQuery(""); }
  function back() { setEditId(null); }
  const q = query.trim().toLowerCase();
  const suggestions = q ? catalogNames.filter(n => n.toLowerCase().includes(q) && !items.includes(n)).slice(0, 6) : [];
  const add = (n: string) => { const v = n.trim(); if (!v || items.length >= 30 || items.some(i => i.toLowerCase() === v.toLowerCase())) return; setItems([...items, v]); setQuery(""); };
  const [dragging, setDragging] = useState<number | null>(null);
  const hold = (ev: React.PointerEvent<HTMLElement>, i: number, immediate: boolean) => {
    if (!immediate && (ev.target as HTMLElement).closest("button")) return;
    const list = (ev.currentTarget.closest(".routine-edit") as HTMLElement | null);
    pressToSort({ clientX: ev.clientX, clientY: ev.clientY, pointerId: ev.pointerId, button: ev.button }, {
      from: i, immediate, scroller: list?.closest(".sheet-body") as HTMLElement | null,
      getUnits: () => Array.from(list?.querySelectorAll<HTMLElement>(".reorder-row") ?? []).map(el => [el]),
      onActive: on => setDragging(on ? i : null),
      onDrop: (f, t) => setItems(cur => { const next = [...cur]; const [m] = next.splice(f, 1); next.splice(t, 0, m); return next; }),
    });
  };
  function save() { if (!r) return; onSave(r.id, r.builtin ? r.name : name.trim() || r.name, items.map(n => ({ name: n }))); back(); }
  return <Drawer open={open} onOpenChange={v => { if (!v) { back(); onClose(); } }}>
    <DrawerContent className="sheet">
      {!r ? <>
        <DrawerHeader><DrawerTitle>Edit routines</DrawerTitle><DrawerDescription>Choose a routine to change its exercises, or make a new one.</DrawerDescription></DrawerHeader>
        <div className="sheet-body routine-list">
          {routines.map(x => <button key={x.id} type="button" className="routine-pick" onClick={() => openRoutine(x)}><b>{x.name}</b><small>{x.edited ? `${x.exercises.length} exercises · your edit` : "Default. Tap to customise"}</small></button>)}
          <div className="routine-new"><input aria-label="New routine name" placeholder="New routine name" maxLength={80} value={newName} onChange={e => setNewName(e.target.value)} /><button type="button" className="primary-button" disabled={!newName.trim()} onClick={() => { const id = onCreate(newName.trim()); setNewName(""); setEditId(id); setName(newName.trim()); setItems([]); }}><Plus size={16} /> Create</button></div>
        </div>
      </> : <>
        <DrawerHeader><DrawerTitle>{r.builtin ? r.name : "Custom routine"}</DrawerTitle><DrawerDescription>Starts with these exercises. Press and hold a row, then drag to reorder.</DrawerDescription></DrawerHeader>
        <div className="sheet-body routine-edit">
          {!r.builtin && <label className="routine-name"><small>NAME</small><input value={name} maxLength={80} onChange={e => setName(e.target.value)} /></label>}
          {items.length === 0 && <p className="routine-empty">No exercises yet. Add some below.</p>}
          {items.map((n, i) => <div className={"reorder-row" + (dragging === i ? " lifting" : "")} data-vaul-no-drag key={n + i} onPointerDown={ev => hold(ev, i, false)}>
            <button type="button" className="drag-handle" aria-label={`Drag to reorder ${n}`} data-vaul-no-drag onPointerDown={ev => { ev.stopPropagation(); hold(ev, i, true); }}><GripVertical size={20} /></button>
            <span className="reorder-num">{i + 1}</span><b>{n}</b>
            <button type="button" className="reorder-btn" aria-label={`Remove ${n}`} onClick={() => setItems(items.filter((_, j) => j !== i))}><X size={20} /></button></div>)}
          <div className="routine-new"><input aria-label="Add exercise" placeholder="Add exercise (search or type a name)" maxLength={80} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === "Enter") add(query); }} /><button type="button" className="primary-button" disabled={!query.trim()} onClick={() => add(query)}><Plus size={16} /> Add</button></div>
          {suggestions.length > 0 && <div className="routine-suggest">{suggestions.map(s => <button key={s} type="button" onClick={() => add(s)}>{s}</button>)}</div>}
          <div className="routine-actions">
            <button type="button" className="primary-button" onClick={save} disabled={!items.length}>Save routine</button>
            <button type="button" className="secondary-button" onClick={back}>Cancel</button>
            {r.builtin && r.edited && <button type="button" className="text-button" onClick={() => { onReset(r.id); back(); }}>Reset to default</button>}
            {!r.builtin && <button type="button" className="text-button danger" onClick={() => { onDelete(r.id); back(); }}><Trash2 size={15} /> Delete routine</button>}
          </div>
        </div>
      </>}
    </DrawerContent>
  </Drawer>;
}
