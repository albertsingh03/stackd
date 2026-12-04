"use client";

import { useState } from "react";
import { Camera } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { fetchFullPhoto, useMachineStore } from "@/lib/machine-store";

/** Small machine photo. Tap to see it full size. Without a photo it offers to add one (opens the picker via onAddPhoto). */
export function MachineThumbnail({ id, label, size = 44, onAddPhoto }: { id?: string; label?: string; size?: number; onAddPhoto?: (trigger: HTMLButtonElement) => void }) {
  const { machines } = useMachineStore();
  const [viewer, setViewer] = useState<{ src?: string; error?: boolean } | null>(null);
  const machine = id ? machines.find(m => m.id === id) : undefined;
  if (!id) return null;
  const name = label || machine?.name || "machine";
  if (!machine?.thumb) return onAddPhoto ? <button type="button" className="thumb-button thumb-empty" style={{ width: size, height: size }} aria-label={`Add photo for ${name}`} onClick={e => onAddPhoto(e.currentTarget)}><Camera size={18} aria-hidden="true" /></button> : null;
  return <>
    <button type="button" className="thumb-button" style={{ width: size, height: size }} aria-label={`View photo of ${name}`} onClick={async () => { setViewer({}); const src = await fetchFullPhoto(id); setViewer(src ? { src } : { error: true }); }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={machine.thumb} alt="" width={size} height={size} decoding="async" />
    </button>
    <Dialog open={!!viewer} onOpenChange={v => { if (!v) setViewer(null); }}>
      <DialogContent className="stackd-dialog machine-photo-lightbox">
        <DialogTitle className="machine-photo-heading">{name}</DialogTitle>
        <DialogDescription className="sr-only">Machine reference photo</DialogDescription>
        {viewer?.src ? <>{/* eslint-disable-next-line @next/next/no-img-element */}<img className="machine-photo-expanded" src={viewer.src} alt={`Photo of ${name}`} /></> : <div role="status" className="machine-photo-status">{viewer?.error ? "This photo is unavailable." : "Loading photo…"}</div>}
      </DialogContent>
    </Dialog>
  </>;
}
