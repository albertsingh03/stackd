"use client";
import { useSyncExternalStore } from "react";
import { exportReference } from "./private-training-reference";
import type { MachineRow } from "./machines";

export type MachineView = MachineRow;
export type Link = { catalogId: string; machineId: string };
type State = { machines: MachineView[]; links: Link[]; ready: boolean; error: string };
let state: State = { machines: [], links: [], ready: false, error: "" };
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => { state = { ...state, ...next }; listeners.forEach(l => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useMachineStore = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getMachines = () => state.machines;
export const machineName = (m: { gym: string; name: string }) => m.gym ? `${m.name} (${m.gym})` : m.name;

async function call(method: string, url: string, body?: unknown): Promise<{ status: number; data: any }> {
  const r = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  let data: any = null; try { data = await r.json(); } catch { /* not JSON */ }
  return { status: r.status, data };
}
const adopt = (d: { machines: MachineView[]; links: Link[] }) => set({ machines: d.machines, links: d.links, ready: true, error: "" });
const IMPORTED = "stackd.machines.imported.v1";

export async function loadMachines() {
  try {
    const { status, data } = await call("GET", "/api/machines");
    if (status !== 200) throw new Error();
    adopt(data);
    // One-time move of machine profiles/photos that used to live only in this browser's storage. Idempotent, never deletes the local copy.
    try {
      if (!localStorage.getItem(IMPORTED)) {
        const ref = exportReference(localStorage);
        if (ref.machines.length) {
          const res = await call("POST", "/api/machines", { action: "import", machines: ref.machines, photos: ref.photos, links: "exerciseMachines" in ref ? ref.exerciseMachines : [] });
          if (res.status === 200) { adopt(res.data); localStorage.setItem(IMPORTED, new Date().toISOString()); }
        } else localStorage.setItem(IMPORTED, "none");
      }
    } catch { /* keep local copy, retry next load */ }
  } catch { set({ error: "Machines could not be loaded.", ready: state.ready }); }
}
export type SaveInput = { id?: string; gym?: string; name: string; description?: string; notes?: string; revision?: number; photo?: { thumb: string; full: string } | null; confirmDifferent?: boolean };
export type SaveResult = { ok: true; machine: MachineView } | { ok: false; error: string; suggestions?: { id: string; gym: string; name: string }[]; existing?: { id: string; gym: string; name: string } };
export async function saveMachineRemote(input: SaveInput): Promise<SaveResult> {
  const before = new Set(state.machines.map(m => m.id));
  try {
    const { status, data } = await call("PUT", "/api/machines", { gym: "", description: "", notes: "", ...input });
    if (status === 200) { adopt(data); const m = input.id ? data.machines.find((x: MachineView) => x.id === input.id) : data.machines.find((x: MachineView) => !before.has(x.id)); return m ? { ok: true, machine: m } : { ok: false, error: "Saved, but the machine was not returned." }; }
    return { ok: false, error: data?.error ?? "Machine could not be saved.", suggestions: data?.suggestions, existing: data?.existing };
  } catch { return { ok: false, error: "No connection. Nothing was changed." }; }
}
export async function linkMachineRemote(catalogId: string, machineId: string, action: "link" | "unlink" = "link") {
  try { const { status, data } = await call("POST", "/api/machines", { action, catalogId, machineId }); if (status === 200) adopt(data); return status === 200; } catch { return false; }
}
export async function deleteMachineRemote(id: string): Promise<string | undefined> {
  try { const { status, data } = await call("DELETE", `/api/machines?id=${id}`); if (status === 200) { adopt(data); return; } return data?.error ?? "Could not delete."; } catch { return "No connection."; }
}
/** Replace only the photo on an existing revision; keep all profile metadata and links. */
export async function saveExistingMachinePhoto(machine: MachineView, photo: NonNullable<SaveInput["photo"]>): Promise<SaveResult> {
  try {
    const { status, data } = await call("PATCH", "/api/machines", { id: machine.id, revision: machine.revision, photo });
    if (status !== 200) return { ok: false, error: data?.error ?? "Photo could not be saved." };
    adopt(data);
    const updated = data.machines.find((m: MachineView) => m.id === machine.id);
    return updated ? { ok: true, machine: updated } : { ok: false, error: "Saved, but the machine was not returned." };
  } catch { return { ok: false, error: "Could not confirm the save. Reopen the photo to check before retrying." }; }
}
export async function fetchFullPhoto(id: string): Promise<string | null> {
  try { const { data } = await call("GET", `/api/machines?photo=${encodeURIComponent(id)}`); return data?.full ?? null; }
  catch { return null; }
}
export const machinesForExercise = (catalogId?: string) => catalogId ? state.links.filter(l => l.catalogId === catalogId).map(l => l.machineId) : [];
