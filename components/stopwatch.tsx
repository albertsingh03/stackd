"use client";
import { useEffect, useRef, useState } from "react";
import { Play, Square } from "lucide-react";

/** Tap to start, tap to stop. Uses wall-clock time, so a locked screen does not lose seconds. */
export function Stopwatch({ disabled, label, onStop, compact }: { disabled?: boolean; label: string; onStop: (seconds: number) => void; compact?: boolean }) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [, tick] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  useEffect(() => { if (startedAt === null) return; timer.current = setInterval(() => tick(n => n + 1), 250); return () => clearInterval(timer.current); }, [startedAt]);
  const secs = startedAt === null ? 0 : Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const text = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  return <button type="button" disabled={disabled} className={"stopwatch-btn" + (startedAt !== null ? " running" : "") + (compact ? " compact" : "")} aria-label={startedAt === null ? `Start stopwatch, ${label}` : `Stop stopwatch, ${label}`}
    onClick={() => { if (startedAt === null) { setStartedAt(Date.now()); return; } const s = Math.max(1, Math.round((Date.now() - startedAt) / 1000)); setStartedAt(null); onStop(Math.min(s, 86400)); }}>
    {startedAt === null ? (compact ? <Play size={13} aria-label="Start stopwatch" /> : <><Play size={15} /> Start</>) : <><Square size={13} /> {text}</>}
  </button>;
}
