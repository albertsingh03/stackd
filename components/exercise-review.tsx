"use client";

import { useEffect, useState } from "react";
import { EQUIPMENT, type Equipment } from "@/lib/catalog-cleanup";
import { equipmentLabel } from "@/components/private-training-reference";
import type { CatalogExercise } from "@/lib/exercise-catalog";

type ReviewItem = { id: string; name: string; movement: string; suggested: Equipment | null };

/** One-tap equipment review for catalog exercises whose names do not say what equipment they use. Renders nothing when the catalog is clean. */
export function ExerciseReview({ catalog, onCatalog }: { catalog: CatalogExercise[]; onCatalog: (exercises: CatalogExercise[]) => void }) {
  const [review, setReview] = useState<ReviewItem[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await fetch("/api/exercises", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "cleanup-plan" }), signal: AbortSignal.timeout(15000) });
        const d = await r.json() as { plan?: { review: ReviewItem[] } };
        if (live && r.ok && d.plan) setReview(d.plan.review);
      } catch { if (live) setReview([]); }
    })();
    return () => { live = false; };
  }, [catalog]);

  async function setEquipment(item: ReviewItem, eq: Equipment) {
    if (busy) return;
    setBusy(item.id); setError("");
    try {
      const r = await fetch("/api/exercises", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "set-equipment", catalogId: item.id, equipment: eq }), signal: AbortSignal.timeout(15000) });
      const d = await r.json() as { exercises?: CatalogExercise[]; error?: string };
      if (r.ok && d.exercises) { onCatalog(d.exercises); setReview(prev => prev?.filter(x => x.id !== item.id) ?? null); }
      else setError(d.error ?? "Could not save. Try again.");
    } catch { setError("No connection. Nothing was changed."); }
    finally { setBusy(""); }
  }

  if (!review || !review.length) return null;
  return <section className="review-card" aria-label="Exercise equipment review">
    <h3>What equipment for {review.length === 1 ? "this exercise" : `these ${review.length} exercises`}?</h3>
    <p className="muted">These names do not say what equipment they use. One tap fixes each, and keeps progress comparisons honest.</p>
    {error && <p className="sheet-error" role="alert">{error}</p>}
    {review.map(item => <div className="review-row" key={item.id}>
      <b>{item.name}</b>
      <div className="chip-grid">{EQUIPMENT.map(e => <button key={e} type="button" className={"chip-choice" + (item.suggested === e ? " on" : "")} disabled={!!busy} onClick={() => void setEquipment(item, e)}>{equipmentLabel(e)}</button>)}</div>
    </div>)}
  </section>;
}
