"use client";

import FoodDiary from "@/components/food-diary";
import { FoodIcon } from "@/components/food-panel";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Stopwatch } from "@/components/stopwatch";
import { pressToSort } from "@/lib/sort-drag";
import { ArrowUpRight, Check, ChevronDown, ChevronUp, ChevronRight, Clock3, CloudCheck, Cog, Download, Dumbbell, GripVertical, History, LoaderCircle, Pencil, Plus, RotateCcw, ShieldCheck, SlidersHorizontal, Timer, Trash2, TrendingUp, Trophy, X } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { Command, CommandInput, CommandList, CommandItem, CommandEmpty } from "@/components/ui/command";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { RoutineEditor } from "@/components/routine-editor";
import { loadSaved, persist, mergeRoutines, type Routine } from "@/lib/routines";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { exerciseMatches, type CatalogExercise } from "@/lib/exercise-catalog";
import { MachineThumbnail } from "@/components/machine-thumbnail";
import { ExerciseDetails } from "@/components/private-training-reference";
import { MachinesManager } from "@/components/machines-manager";
import { NextWorkoutCard } from "@/components/next-workout-card";
import { buildCoachExercises, type CoachMove } from "@/lib/next-workout";
import { ExerciseReview } from "@/components/exercise-review";
import { EditWorkout } from "@/components/edit-workout";
import { exportReference, machineLabel, type Machine } from "@/lib/private-training-reference";
import { getMachines, loadMachines, machineName } from "@/lib/machine-store";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { GRIP_LABEL, gripSchema, type Grip, KIND_LABEL, fmtSet, setReferences, setLabels, inferKind, kindOf, type ExerciseKind, completedSets, isLoggedSet, logEnteredSets, previousExercise, progressPoints, volume, workoutSchema, sessionClock, resumeSession, stopSessionTimer, workoutPayload as transport, sameWorkoutPayload as samePayload, newWorkoutSet as newSet, freshWorkout, WORKOUT_TEMPLATES, ROUTINE_STARTERS, hasSetupGroups, setupGroups, nextSetType, setTypeTag, setupIdentity, sameName, type TemplateId, type Exercise, type LiftSet, type Workout } from "@/lib/workouts";

import { closedSegment, lastConfirmedMachine, sameBlock, selectMachineForFuture } from "@/lib/machine-segments";
import { useRequestScope } from "@/lib/use-request-scope";
import { loadWorkoutPages, MAX_SAVE_BATCH } from "@/lib/workout-requests";

const number = (n: number) => n.toLocaleString("en-AU", { maximumFractionDigits: 1 });
const date = (s: string) => new Date(s).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
const DRAFT_KEY = "stackd.unsaved-workout.v1";
export type Account = { name: string; email: string; signOutHref: string };
export default function WorkoutApp({ account }: { account?: Account }) {
  const beginLoad = useRequestScope();
  const beginCatalog = useRequestScope();
  const beginCreate = useRequestScope();
  const beginSave = useRequestScope();
  const beginDelete = useRequestScope();
  const beginFinish = useRequestScope();
  const draftRef = useRef<Workout | null>(null);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [draft, setDraft] = useState<Workout | null>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [saveStatus, setSaveStatus] = useState("saved");
  const [tab, setTab] = useState("workout");
  const [picker, setPicker] = useState(false);
  const exerciseDialog = useRef<HTMLDivElement | null>(null);
  const [customName, setCustomName] = useState("");
  const [catalog, setCatalog] = useState<CatalogExercise[]>([]);
  const [catalogReady, setCatalogReady] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [catalogBusy, setCatalogBusy] = useState(false);
  const catalogLock = useRef(false);
  const [confirmDifferent, setConfirmDifferent] = useState(false);
  const [removeEntry, setRemoveEntry] = useState<{ exerciseId: string; setId?: string } | null>(null);
  // Fuzzy-matching the full catalog is expensive: only compute while the picker is open, and memoize per query/catalog.
  const matches = useMemo(() => picker ? exerciseMatches(customName, catalog) : [], [picker, customName, catalog]);
  const exactMatch = matches.some(m => m.exact);
  const similarMatches = matches.filter(m => m.similar && !m.exact);
  const applyCatalog = useCallback((result: { exercises: CatalogExercise[] }) => { setCatalogError(""); setCatalog(result.exercises); setCatalogReady(true); }, []);
  const loadCatalog = useCallback(() => {
    const { signal, isCurrent } = beginCatalog();
    return (async () => {
    try {
      const response = await fetch("/api/exercises", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "initialize" }), signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
      const result = await response.json() as { exercises: CatalogExercise[]; exercise: CatalogExercise; suggestions?: CatalogExercise[]; error?: string; reused?: boolean };
      if (!isCurrent()) return;
      if (!response.ok) throw new Error(result.error);
      return result;
    } catch (e) { throw e; }
    })().then(result => { if (isCurrent() && result) applyCatalog(result); }, e => { if (isCurrent()) setCatalogError(e instanceof Error ? e.message : "Exercise database unavailable."); });
  }, [applyCatalog, beginCatalog]);
  useEffect(() => { void loadCatalog(); }, [loadCatalog]);
  // Dead hang and Plank are timed by default. Adds the names if missing and sets Dead hang to time once, only where no type is set yet.
  const defaultsDone = useRef(false);
  useEffect(() => {
    if (!catalogReady || defaultsDone.current) return; defaultsDone.current = true;
    void (async () => {
      try {
        let list = catalog; let changed = false;
        const post = async (body: object) => { const r = await fetch("/api/exercises", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return r.ok ? await r.json() as { exercises?: CatalogExercise[]; exercise?: CatalogExercise } : null; };
        for (const n of ["Dead hang", "Plank"]) {
          const hit = list.find(c => c.name.toLowerCase() === n.toLowerCase());
          if (!hit) { const r = await post({ name: n, confirmDifferent: true, kind: "time" }); if (r?.exercise) { list = [...list, r.exercise]; changed = true; } }
          else if (!hit.kind) { const r = await post({ action: "set-kind", catalogId: hit.id, kind: "time" }); if (r?.exercises) { list = r.exercises; changed = true; } }
        }
        if (changed) setCatalog([...list].sort((a, b) => a.name.localeCompare(b.name)));
      } catch { /* Defaults are retried on the next visit. */ }
    })();
  }, [catalogReady, catalog]);
  useEffect(() => { void loadMachines(); }, []);
  const [detail, setDetail] = useState<Workout | null>(null);
  const [restDuration, setRestDuration] = useState(() => { try { const v = Number(localStorage.getItem("stackd.rest-duration.v1")); return v >= 5 && v <= 3600 ? v : 90; } catch { return 90; } });
  const [restStep, setRestStep] = useState(() => { try { const v = Number(localStorage.getItem("stackd.rest-step.v1")); return v >= 5 && v <= 300 ? v : 15; } catch { return 15; } });
  const [restOverrides, setRestOverridesState] = useState<Record<string, number>>(() => { try { return JSON.parse(localStorage.getItem("stackd.rest-overrides.v1") || "{}") as Record<string, number>; } catch { return {}; } });
  const setRestOverrides = (next: Record<string, number>) => { setRestOverridesState(next); try { localStorage.setItem("stackd.rest-overrides.v1", JSON.stringify(next)); } catch { /* optional storage */ } };
  const [rest, setRest] = useState<{ endsAt: number; total: number } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyFor, setHistoryFor] = useState<Exercise | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [routineOpen, setRoutineOpen] = useState(false);
  const [savedRoutines, setSavedRoutines] = useState<ReturnType<typeof loadSaved>>([]);
  useEffect(() => { setSavedRoutines(loadSaved()); }, []);
  const routines = useMemo(() => mergeRoutines(savedRoutines), [savedRoutines]);
  const updateSaved = (fn: (r: ReturnType<typeof loadSaved>) => ReturnType<typeof loadSaved>) => setSavedRoutines(prev => { const next = fn(prev); persist(next); return next; });
  const [lastReference, setLastReference] = useState<Record<string, boolean>>({});
  const [gripFor, setGripFor] = useState<Exercise | null>(null);
  const [kindFor, setKindFor] = useState<Exercise | null>(null);
  const [kindChoice, setKindChoice] = useState<ExerciseKind | null>(null);
  const [typeFor, setTypeFor] = useState<{ e: Exercise; s: LiftSet } | null>(null);
  const [restDone, setRestDone] = useState<number | null>(null);
  useEffect(() => { if (restDone === null) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [restDone]);
  const audioRef = useRef<AudioContext | null>(null);
  function primeAudio() { try { const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext; if (!audioRef.current) audioRef.current = new AC(); void audioRef.current.resume(); } catch { /* optional */ } }
  function alarm() { try { navigator.vibrate?.([300, 120, 300, 120, 300]); } catch { /* not on iOS */ } try { const ctx = audioRef.current; if (!ctx) return; [0, 0.28, 0.56].forEach(t => { const o = ctx.createOscillator(); const g = ctx.createGain(); o.frequency.value = 880; g.gain.value = 0.25; o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.18); }); } catch { /* optional */ } }
  const draggingRef = useRef<string | null>(null);
  const [editTarget, setEditTarget] = useState<Workout | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Workout | null>(null);
  const [finishOpen, setFinishOpen] = useState(false);
  const [customTitle, setCustomTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [progressName, setProgressName] = useState("");
  const [progressSetup, setProgressSetup] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const pending = useRef<Workout | null>(null);
  const outstanding = useRef<Workout | null>(null);
  const unparsedRecovery = useRef<string | null>(null);
  const revisions = useRef<Record<string, number>>({});
  const inFlight = useRef<Promise<boolean> | null>(null);
  const blocked = useRef(false);
  const autoSavePaused = useRef(false);
  const dirty = useRef(false);
  const actionLock = useRef(false);
  const activeId = useRef<string | null>(null);
  const clock = draft ? sessionClock(draft, now) : null;
  const timerRunning = clock?.running ?? false;

  const load = useCallback(() => {
    const { signal, isCurrent } = beginLoad();
    return loadWorkoutPages(fetch, signal).then(all => {
      if (!isCurrent()) return;
      setError("");
      all.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
      setWorkouts(all);
      all.forEach(w => { revisions.current[w.id] = w.revision; });
      let active = all.find(w => !w.completedAt) ?? null;
      try {
        const savedDraft = sessionStorage.getItem(DRAFT_KEY);
        const envelope = savedDraft ? JSON.parse(savedDraft) : null;
        const rawDraft = envelope?.draft ?? envelope;
        const local = rawDraft ? workoutSchema.safeParse(transport(rawDraft)) : null;
        if (local?.success) {
          active = local.data;
          revisions.current[active.id] = local.data.revision;
          pending.current = active; dirty.current = true;
          const priorRequest = envelope?.outstanding ? workoutSchema.safeParse(envelope.outstanding) : null;
          if (priorRequest?.success) outstanding.current = priorRequest.data;
          setSaveStatus("unsaved");
          toast("Your unsaved workout has been recovered.");
        } else if (savedDraft) {
          unparsedRecovery.current = savedDraft;
          setError("A local recovery copy could not be opened. Export your log to preserve that copy before continuing.");
        }
      } catch { try { unparsedRecovery.current = sessionStorage.getItem(DRAFT_KEY); } catch { /* optional storage */ } }
      activeId.current = active?.id ?? null;
      draftRef.current = active;
      setNow(Date.now()); setDraft(active); setLoaded(true);
    }).catch(e => { if (isCurrent()) setError(e instanceof Error ? e.message : "Could not load workouts."); }).finally(() => { if (isCurrent()) setLoading(false); });
  }, [beginLoad]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!timerRunning) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const refresh = () => {
      clearInterval(timer);
      if (!document.hidden) {
        setNow(Date.now());
        timer = setInterval(() => setNow(Date.now()), 15000);
      }
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [timerRunning]);
  useEffect(() => {
    if (!rest) return;
    const tick = setInterval(() => { setNow(Date.now()); if (rest.endsAt - Date.now() <= 0) { setRest(null); setRestDone(rest.endsAt); alarm(); toast("Rest over. Go."); } }, 1000);
    return () => clearInterval(tick);
  }, [rest]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  function remember(w: Workout) {
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ draft: { ...transport(w), revision: revisions.current[w.id] ?? w.revision }, outstanding: outstanding.current })); } catch { /* Storage unavailable: keep in memory and warn on leave. */ }
  }

  const flush = useCallback(async (automatic = false): Promise<boolean> => {
    if (automatic && autoSavePaused.current) return false;
    if (inFlight.current) return inFlight.current;
    if (blocked.current) return false;
    autoSavePaused.current = false;
    const { signal, isCurrent } = beginSave();
    const task = (async () => {
      let requests = 0;
      while (isCurrent() && (pending.current || outstanding.current)) {
        if (++requests > MAX_SAVE_BATCH) {
          autoSavePaused.current = true;
          setSaveStatus("unsaved");
          setError("Saving paused after several updates. Your edits are kept. Tap Retry to continue.");
          return false;
        }
        const current: Workout = outstanding.current ?? transport({ ...pending.current!, revision: revisions.current[pending.current!.id] ?? pending.current!.revision });
        outstanding.current = current;
        remember(pending.current ?? current);
        setSaveStatus("saving");
        try {
          const response = await fetch("/api/workouts", { method: "PUT", signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), headers: { "Content-Type": "application/json" }, body: JSON.stringify(current) });
          const result = await response.json() as { workout: Workout; error?: string };
          if (!isCurrent()) return false;
          if (!response.ok) {
            if (response.status === 409) blocked.current = true;
            if (response.status < 500) outstanding.current = null;
            remember(pending.current ?? current);
            throw new Error(result.error);
          }
          const saved = workoutSchema.parse(result.workout);
          if (!samePayload(current, saved)) {
            blocked.current = true;
            throw new Error("The save response did not match your workout. Your local edits are kept. Export them before reloading.");
          }
          outstanding.current = null;
          blocked.current = false;
          revisions.current[saved.id] = saved.revision;
          setWorkouts(prev => [saved, ...prev.filter(w => w.id !== saved.id)].sort((a, b) => b.startedAt.localeCompare(a.startedAt)));
          if (pending.current && samePayload(pending.current, saved)) pending.current = null;
          if (pending.current) remember(pending.current);
          else {
            dirty.current = false;
            try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* optional recovery */ }
            if (draftRef.current?.id === saved.id) draftRef.current = { ...draftRef.current, revision: saved.revision };
            setDraft(prev => prev?.id === saved.id ? { ...prev, revision: saved.revision } : prev);
          }
          setError("");
        } catch (e) {
          if (!isCurrent()) return false;
          autoSavePaused.current = true;
          setSaveStatus("unsaved"); setError(e instanceof Error ? e.message : "Not saved yet. Check your connection and retry.");
          return false;
        }
      }
      if (!isCurrent()) return false;
      setSaveStatus("saved"); return true;
    })();
    inFlight.current = task;
    try { return await task; } finally { inFlight.current = null; }
  }, [beginSave]);

  useEffect(() => {
    if (!pending.current) return;
    const timer = setTimeout(() => { void flush(true); }, 500);
    return () => clearTimeout(timer);
  }, [draft, flush]);

  const changeWorkout = useCallback((time: number, w: Workout, activity = true) => {
    if (activity && actionLock.current) return;
    const active = draftRef.current;
    if (activity && active && sessionClock(active, time).needsReview) {
      setNow(time); toast("Resume or finish this paused session first."); return;
    }
    if (activity && !w.timer && !w.completedAt) w = resumeSession(w, time);
    if (!w.completedAt) w = logEnteredSets(w);
    autoSavePaused.current = false;
    blocked.current = false;
    if (activity && w.timer?.runningSince) w = { ...w, timer: { ...w.timer, lastActivityAt: new Date(time).toISOString() } };
    activeId.current = w.id;
    setNow(time);
    pending.current = w; dirty.current = true;
    draftRef.current = w;
    remember(w); setDraft(w); setSaveStatus("unsaved");
  }, []);
  const history = useMemo(() => workouts.filter(w => !!w.completedAt), [workouts]);
  const totalSets = history.reduce((n, w) => n + completedSets(w).length, 0);
  const trackedNames = [...new Set(history.flatMap(w => w.exercises.filter(e => e.sets.some(s => s.done)).map(e => e.name)))].sort();

  const selectedProgress = trackedNames.includes(progressName) ? progressName : trackedNames[0] ?? "";
  const groups = setupGroups(history, selectedProgress);
  const selectedSetup = groups.some(([id]) => id === progressSetup) ? progressSetup : "";
  const hasUntaggedProgress = groups.some(([id]) => !id);
  const rawPoints = progressPoints(history, selectedProgress, selectedSetup);
  const progKind = kindOf(history.flatMap(w => w.exercises).filter(x => x.name === selectedProgress).at(-1) ?? {});
  const progUnit = progKind === "time" || progKind === "weight_time" ? "s" : "reps";
  const points = progKind === "weight" ? rawPoints : rawPoints.map(p => ({ ...p, weight: p.reps }));
  const setupScoped = hasSetupGroups(history, selectedProgress);
  const canRankSetup = !setupScoped || !!selectedSetup;
  const thisWeek = history.filter(w => new Date(w.startedAt).getTime() >= now - 7 * 86400000);

  const starting = useRef(false);
  async function startStarter(time: number, w: Workout, list: { name: string }[]) {
    starting.current = true;
    try {
      const made: Exercise[] = [];
      const added: CatalogExercise[] = [];
      for (const x of list) {
        const response = await fetch("/api/exercises", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(15000), body: JSON.stringify({ name: x.name, confirmDifferent: true }) });
        const result = await response.json() as { exercise?: CatalogExercise; error?: string };
        if (!response.ok || !result.exercise) throw new Error(result.error || "Could not load this routine.");
        added.push(result.exercise);
        const id = crypto.randomUUID();
        { const k = (result.exercise.kind as ExerciseKind | null | undefined) ?? inferKind(result.exercise.name); made.push({ name: result.exercise.name, catalogId: result.exercise.id, ...(k !== "weight" ? { kind: k } : {}), id, blockId: id, sets: [newSet()] }); }
      }
      setCatalog(prev => [...prev.filter(e => !added.some(a => a.id === e.id)), ...added].sort((a, b) => a.name.localeCompare(b.name)));
      w.exercises = made;
      revisions.current[w.id] = 0; changeWorkout(time, w); setTab("workout"); setDetail(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not load this routine.");
      revisions.current[w.id] = 0; changeWorkout(time, w); setTab("workout"); setDetail(null); setPicker(true);
    } finally { starting.current = false; }
  }
  function startRoutine(r: Routine) {
    if (!r.edited || !r.exercises.length) { start(Date.now(), undefined, r.id as TemplateId); return; }
    if (starting.current) return;
    if (activeId.current || actionLock.current) { setTab("workout"); toast("Finish or discard your current session first."); return; }
    const w = freshWorkout(Date.now(), r.builtin ? (r.id as TemplateId) : undefined); w.name = r.name;
    void startStarter(Date.now(), w, r.exercises);
  }
  function routineDefault(id: string): string[] {
    const t = WORKOUT_TEMPLATES.find(x => x.id === id); if (!t) return [];
    const last = history.filter(h => !!h.completedAt && h.name === t.name && h.exercises.length).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    if (last) { const seen = new Set<string>(); return last.exercises.filter(e => { const k = e.blockId ?? e.id; if (seen.has(k)) return false; seen.add(k); return true; }).map(e => e.name); }
    return (ROUTINE_STARTERS[id] ?? []).map(x => x.name);
  }
  function start(time: number, from?: Workout, template?: TemplateId, title?: string) {
    if (starting.current) return;
    if (activeId.current || actionLock.current) { setTab("workout"); toast("Finish or discard your current session first."); return; }
    const w = freshWorkout(time, template);
    if (title?.trim()) w.name = title.trim().slice(0, 80);
    if (from) {
      w.name = from.name;
      // Repeat the exercise layout only; explicitly choose today's cable setup.
      w.exercises = from.exercises.filter((e,i,list) => e.sets.some(s => s.done) && !list.slice(0,i).some(p => p.sets.some(s => s.done) && sameBlock(p,e))).map(e => ({
        name: e.name, ...(e.catalogId ? { catalogId: e.catalogId } : {}), ...(e.kind ? { kind: e.kind } : {}), id: crypto.randomUUID(), sets: e.sets.filter(s => s.done).map(() => newSet()),
      })).map(e=>({...e,blockId:e.id}));
    }
    let preloaded = !!from;
    if (template && !from) {
      const tname = WORKOUT_TEMPLATES.find(t => t.id === template)!.name;
      const last = history.filter(h => !!h.completedAt && h.name === tname && h.exercises.length).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
      if (last) {
        const seen = new Set<string>();
        w.exercises = last.exercises.filter(e => { const k = (e.blockId ?? e.id); if (seen.has(k)) return false; seen.add(k); return true; }).map(e => { const id = crypto.randomUUID(); const n = e.sets.filter(s => s.done).length || e.sets.length || 3; return ({ name: e.name, ...(e.catalogId ? { catalogId: e.catalogId } : {}), ...(e.kind ? { kind: e.kind } : {}), id, blockId: id, sets: Array.from({ length: n }, () => newSet()) }); });
        preloaded = w.exercises.length > 0;
      } else if (ROUTINE_STARTERS[template]) {
        void startStarter(time, w, ROUTINE_STARTERS[template]); return;
      }
    }
    revisions.current[w.id] = 0; changeWorkout(time, w); setTab("workout"); setDetail(null);
    if (!preloaded) setPicker(true);
  }
  function startCoachWorkout(title: string, moves: CoachMove[]) {
    if (starting.current || activeId.current || actionLock.current || !catalogReady || !moves.length) return false;
    // An open preview might outlast a catalog change. Do not preload stale exercise IDs or labels.
    if (moves.some(m => !catalog.some(c => c.id === m.catalogId && c.name === m.name))) return false;
    const time = Date.now();
    const w = freshWorkout(time); w.name = title.trim().slice(0, 80) || "Workout";
    w.exercises = buildCoachExercises(moves);
    revisions.current[w.id] = 0;
    changeWorkout(time, w); setTab("workout"); setDetail(null);
    return true;
  }
  const addExercise = useCallback((time: number, family: Pick<CatalogExercise, "id" | "name"> & { kind?: string | null }) => {
    const draft = draftRef.current;
    if (!draft || !family.name.trim()) return false;
    if (actionLock.current || sessionClock(draft, time).needsReview) { toast("Resume your session before adding an exercise."); return false; }
    const name = family.name.trim();
    if (draft.exercises.length >= 30) { toast("A session supports up to 30 exercises."); return false; }
    const id=crypto.randomUUID();
    let initialMachine: Machine | undefined;
    if(family.id) {
      try { initialMachine=lastConfirmedMachine(history,{catalogId:family.id},getMachines(),draft); } catch { /* No reliable local profile: leave untagged. */ }
    }
    const setup=initialMachine?machineLabel(initialMachine):undefined;
    const prior = previousExercise(history.filter(w => w.id !== draft.id), name,setup,initialMachine?.id)?.sets.filter(s => s.done);
    const kind = (family.kind === "time" || family.kind === "bodyweight" || family.kind === "weight_time" ? family.kind : family.kind === "weight" ? "weight" : inferKind(name)) as ExerciseKind;
    const e: Exercise = { id,name, blockId:id,...(family.id?{catalogId:family.id}:{}) ,...(kind !== "weight" ? { kind } : {}),
      ...(initialMachine?{machineId:initialMachine.id,setup,machineDefault:true as const}:{}), sets: prior?.length ? prior.map(() => newSet()) : [newSet()] };
    changeWorkout(time, { ...draft, exercises: [...draft.exercises, e] }); setPicker(false); setCustomName(""); setKindChoice(null); setConfirmDifferent(false); return "added" as const;
  }, [history, changeWorkout]);
  function changeKind(e: Exercise, kind: ExerciseKind) {
    if (kindOf(e) === kind) { setKindFor(null); return; }
    updateExercise(Date.now(), e.id, x => { const { kind: _old, ...rest } = x; return { ...rest, ...(kind !== "weight" ? { kind } : {}), sets: kind === "weight" || kind === "weight_time" ? x.sets : x.sets.map(v => v.reps ? { ...v, weight: "0" } : v) }; });
    setKindFor(null);
    if (e.catalogId) void fetch("/api/exercises", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "set-kind", catalogId: e.catalogId, kind }) }).then(async r => { const j = await r.json() as { exercises?: CatalogExercise[] }; if (r.ok && j.exercises) setCatalog(j.exercises); }).catch(() => { /* This session still uses the new type. */ });
  }
  async function createExercise() {
    if (catalogLock.current || !catalogReady || !customName.trim()) return;
    const { signal, isCurrent } = beginCreate();
    const workoutId = activeId.current;
    catalogLock.current = true; setCatalogBusy(true); setCatalogError("");
    try {
      const response = await fetch("/api/exercises", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), body: JSON.stringify({ name: customName, confirmDifferent, kind: kindChoice ?? inferKind(customName) }) });
      const result = await response.json() as { exercises: CatalogExercise[]; exercise: CatalogExercise; suggestions?: CatalogExercise[]; error?: string; reused?: boolean };
      if (!isCurrent()) return;
      if (!response.ok) {
        if (result.suggestions) { setCatalog(prev => [...prev.filter(e => !result.suggestions!.some((x: CatalogExercise) => x.id === e.id)), ...result.suggestions!]); setConfirmDifferent(false); }
        throw new Error(result.error);
      }
      const exercise: CatalogExercise = result.exercise;
      setCatalog(prev => [...prev.filter(e => e.id !== exercise.id), exercise].sort((a, b) => a.name.localeCompare(b.name)));
      if (activeId.current === workoutId && addExercise(Date.now(), result.reused ? exercise : { ...exercise, kind: exercise.kind ?? kindChoice ?? inferKind(customName) }) === "added") toast.success(result.reused ? "Used the existing exercise." : "Exercise added to your database.");
    } catch (e) { if (isCurrent()) setCatalogError(e instanceof Error ? e.message : "Could not save exercise."); }
    finally { catalogLock.current = false; if (isCurrent()) setCatalogBusy(false); }
  }
  function chooseGrip(exerciseId: string, grip?: Grip) {
    const time = Date.now();
    const current = draftRef.current;
    if (!current || actionLock.current || sessionClock(current, time).needsReview) return;
    const index = current.exercises.findIndex(e => e.id === exerciseId);
    if (index < 0 || closedSegment(current, index)) return;
    if (current.exercises[index].grip !== grip) {
      changeWorkout(time, { ...current, exercises: current.exercises.map(e => e.id === exerciseId ? { ...e, grip } : e) });
    }
    setGripFor(null);
  }
  function updateExercise(time: number, id: string, update: (e: Exercise) => Exercise) {
    if (draft) changeWorkout(time, { ...draft, exercises: draft.exercises.map(e => e.id === id ? update(e) : e) });
  }
  async function updateCatalogExercise(action: "set-equipment" | "set-note", catalogId: string, value: string): Promise<boolean> {
    try {
      const body = action === "set-equipment" ? { action, catalogId, equipment: value } : { action, catalogId, note: value };
      const response = await fetch("/api/exercises", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
      const result = await response.json() as { exercises?: CatalogExercise[]; error?: string };
      if (!response.ok || !result.exercises) { toast(result.error ?? "Could not save."); return false; }
      setCatalog(result.exercises); return true;
    } catch { toast("Could not save. Try again."); return false; }
  }
  function bestHistoricalWeight(name: string, setup: string | undefined, machineId: string | undefined, before?: string) {
    const id = setupIdentity(setup, machineId);
    let best = 0;
    for (const w of history) if (w.completedAt && (!before || w.startedAt < before)) for (const ex of w.exercises) if (sameName(ex.name, name) && setupIdentity(ex.setup, ex.machineId) === id) for (const s of ex.sets) if (s.done && s.type !== "warmup" && Number(s.weight) > best) best = Number(s.weight);
    return best;
  }
  function suggestedFor(exercise: Exercise, current: Workout) {
    try { return lastConfirmedMachine(history, exercise, getMachines(), current); } catch { return; }
  }
  function switchMachine(time: number, exerciseId: string, profile?: Machine) {
    const w = draftRef.current;
    if (!w || actionLock.current || sessionClock(w,time).needsReview) return;
    const result = selectMachineForFuture(w, exerciseId, profile,time);
    if ("error" in result) return result.error;
    if (result.workout !== w) changeWorkout(time, result.workout);
  }
  function updateSet(time: number, e: Exercise, s: LiftSet, update: Partial<LiftSet>) {
    const current = draftRef.current;
    if (!current) return;
    const i = current.exercises.findIndex(x => x.id === e.id);
    if (i < 0 || closedSegment(current,i)) return;
    const exact = current.exercises[i];
    const before = exact.sets.find(v => v.id === s.id);
    if (!before) return;
    const wasLogged = isLoggedSet(before);
    const next = { ...before, ...update };
    if (!wasLogged && isLoggedSet(next)) { const dur = restOverrides[e.catalogId ?? "name:" + e.name.toLowerCase()] ?? restDuration; setRestDone(null); primeAudio(); setRest({ endsAt: time + dur * 1000, total: dur }); toast(`Set logged. Rest ${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, "0")} started.`); }
    const w = current.timer && !current.timer.runningSince ? resumeSession(current, time) : current;
    changeWorkout(time, { ...w, exercises: w.exercises.map(x => x.id === exact.id ? { ...x, sets: x.sets.map(v => v.id === s.id ? next : v) } : x) });
  }
  function cycleSetType(time: number, e: Exercise, s: LiftSet) { updateSet(time, e, s, { type: nextSetType(s.type) }); }
  function segmentGroups(list: Exercise[]) { const groups: Exercise[][] = []; for (const ex of list) { const last = groups[groups.length - 1]; if (last && sameBlock(last[0], ex)) last.push(ex); else groups.push([ex]); } return groups; }
  function beginDrag(ev: React.PointerEvent, ex: Exercise, immediate: boolean) {
    const w0 = draftRef.current;
    if (!w0 || actionLock.current || sessionClock(w0, Date.now()).needsReview) return;
    const groups = segmentGroups(w0.exercises);
    const from = groups.findIndex(g => g.some(x => x.id === ex.id));
    if (from < 0 || closedSegment(w0, w0.exercises.findIndex(x => x.id === ex.id))) return;
    pressToSort({ clientX: ev.clientX, clientY: ev.clientY, pointerId: ev.pointerId, button: ev.button }, {
      from, immediate, bodyClass: "sorting",
      getUnits: () => segmentGroups(draftRef.current?.exercises ?? []).map(g => g.map(x => document.getElementById(`workout-exercise-${x.id}`)).filter((el): el is HTMLElement => !!el)),
      onActive: on => setDragId(on ? ex.id : null),
      onDrop: (f, t) => { const w = draftRef.current; if (!w) return; const gs = segmentGroups(w.exercises); const next = [...gs]; const [g] = next.splice(f, 1); next.splice(t, 0, g); changeWorkout(Date.now(), { ...w, exercises: next.flat() }); },
    });
  }
  async function finish(time: number) {
    if (!draft || !completedSets(draft).length || actionLock.current) return;
    actionLock.current = true; setBusy(true);
    const { isCurrent } = beginFinish();
    const finished = { ...stopSessionTimer(logEnteredSets(draft), time), completedAt: draft.completedAt || new Date(time).toISOString() };
    changeWorkout(time, finished, false);
    const saved = await flush();
    if (!isCurrent()) return;
    if (saved) { draftRef.current = null; activeId.current = null; setDraft(null); setFinishOpen(false); setTab("history"); toast.success("Workout finished. Every set counts."); }
    else toast.error("Not saved yet. Check your connection, then tap Finish & save again. Your sets are kept.");
    actionLock.current = false; setBusy(false);
  }
  async function removeWorkout() {
    if (!deleteTarget || actionLock.current) return;
    const { signal, isCurrent } = beginDelete();
    actionLock.current = true; setBusy(true);
    try {
      if (draft?.id === deleteTarget.id && !await flush()) throw new Error("Save or export your edits before discarding this workout.");
      const response = await fetch(`/api/workouts?id=${deleteTarget.id}&revision=${revisions.current[deleteTarget.id] ?? deleteTarget.revision}`, { method: "DELETE", signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
      const result = await response.json() as { error?: string };
      if (!isCurrent()) return;
      if (!response.ok) throw new Error(result.error);
      setWorkouts(ws => ws.filter(w => w.id !== deleteTarget.id));
      if (draft?.id === deleteTarget.id) { draftRef.current = null; activeId.current = null; setDraft(null); }
      setDeleteTarget(null); setDetail(null); toast("Workout deleted.");
    } catch (e) { if (!isCurrent()) return; toast.error(e instanceof Error ? e.message : "Could not delete workout."); }
    actionLock.current = false; setBusy(false);
  }
  function exportLog() {
    let references:ReturnType<typeof exportReference>|undefined;
    let referenceUnavailable=false;
    try {
      const result=exportReference(localStorage);
      if(result.notes.length||result.machines.length||result.photos.length)references=result;
    } catch {
      referenceUnavailable=true;
      toast.error("The workout export is available, but local notes and photos could not be included. They were not changed.");
    }
    const hasSetup = [...workouts, pending.current, outstanding.current].some(w => w?.exercises.some(e => !!e.setup));
    const blob = new Blob([JSON.stringify({ app: "Stackd", schemaVersion: references ? 3 : hasSetup ? 2 : 1, ...(references ? { privateReferences: references } : {}), ...(referenceUnavailable ? { privateReferenceExport:"unavailable" } : {}), ...(hasSetup ? { builtInTemplates: WORKOUT_TEMPLATES } : {}), exportedAt: new Date().toISOString(), weightUnit: "kg", workouts, unsavedDraft: pending.current, unacknowledgedRequest: outstanding.current, unparsedRecovery: unparsedRecovery.current }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = `stackd-workouts-${new Date().toISOString().slice(0, 10)}.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const currentSets = draft ? completedSets(draft).length : 0;
  const plannedSets = draft?.exercises.reduce((n, e) => n + e.sets.length, 0) ?? 0;

  return <div className="app-shell">
    <Toaster position="top-center" theme="dark" />
    <header className="topbar"><Link href="/" className="brand" aria-label="Stackd home"><span className="brand-mark"><Dumbbell size={23} strokeWidth={2.7} /></span><span>stackd<span className="brand-stop">.</span></span></Link><div className="topbar-right"><button className="icon-button" aria-label="Settings" onClick={() => setSettingsOpen(true)}><SlidersHorizontal size={18} /></button><span className="private-label"><ShieldCheck size={15} />Private training log</span><button className="icon-button export-button" onClick={() => { void exportLog(); }} disabled={!loaded} aria-label="Export workout log"><Download size={18} /><span>Export log</span></button></div></header>
    <main className="workspace">
      <Tabs value={tab} onValueChange={setTab} className="main-tabs">
        <div className="workspace-heading" data-food-tab={tab === "food" || undefined}><div hidden={tab === "food"}><p className="eyebrow">YOUR TRAINING, ON RECORD</p><h1>Make every set count<span>.</span></h1></div><TabsList className="nav-tabs"><TabsTrigger value="workout"><Dumbbell />Workout</TabsTrigger><TabsTrigger value="history"><History />History</TabsTrigger><TabsTrigger value="progress"><TrendingUp />Progress</TabsTrigger><TabsTrigger value="machines"><Cog />Machines</TabsTrigger><TabsTrigger value="food"><FoodIcon name="food" />Food</TabsTrigger></TabsList></div>
        {error && <div role="alert" className="error-banner"><div><strong>{loaded ? "Your changes need attention" : "Unable to load your log"}</strong><p>{error}</p></div><button className="secondary-button" onClick={() => { if (loaded) void flush(); else { setLoading(true); setError(""); void load(); } }}>Retry</button>{loaded && <button className="secondary-button" onClick={() => { void exportLog(); }}>Export edits</button>}</div>}
        {loading ? <div className="loading"><LoaderCircle className="spin" /> Loading your training log…</div> : !loaded ? <div className="panel empty"><CloudCheck /><h2>Your saved workouts stay safe.</h2><p>Reconnect and retry to open your log.</p></div> : <>
        <TabsContent value="workout">
          <div className="workout-grid"><section className="session-main">
            {draft ? <>
              <div className="session-header sticky-header"><div><input className="session-title" aria-label="Workout name" disabled={busy || !!clock?.needsReview} value={draft.name} maxLength={80} onChange={e => { const time = Date.now(); changeWorkout(time, { ...draft, name: e.target.value }); }} onBlur={() => { if (!draft.name.trim()) changeWorkout(Date.now(), { ...draft, name: "Workout" }); }} /><p className="session-meta"><Clock3 size={14} />{clock?.elapsedMs === null ? "Duration unavailable" : `${Math.floor((clock?.elapsedMs ?? 0) / 60000)} min`}{clock?.needsReview ? " · Paused" : ""} <span>·</span>{currentSets} {currentSets === 1 ? "set" : "sets"}<span>·</span>{number(volume(draft))} kg</p></div><button className="primary-button" onClick={() => setFinishOpen(true)} disabled={!currentSets || busy}>Finish <Check size={17} /></button></div>
              {clock?.needsReview && <div className="panel session-review" role="status"><h2>This session was left open</h2><p>The timer has paused. Your sets are safe. Resume to keep logging, finish your completed sets, or discard the session.</p>{clock.elapsedMs === null && <p>This older session has no activity record, so its duration cannot be recovered reliably.</p>}<button className="secondary-button" disabled={busy} onClick={() => changeWorkout(Date.now(), resumeSession(draft, Date.now()), false)}>Resume session</button></div>}
              
              <fieldset className="session-fields" disabled={busy || !!clock?.needsReview || !!draft.completedAt}>
              {!draft.exercises.length && <div className="panel empty compact"><Dumbbell size={34} /><h2>First exercise. Fresh start.</h2><p>Add a lift to start logging your sets.</p><button className="primary-button" onClick={() => setPicker(true)}><Plus size={17} /> Add exercise</button></div>}
              {draft.exercises.map((e, index) => { const frozen = closedSegment(draft,index); const priorSegment = draft.exercises.slice(0,index).some(p => sameBlock(p,e)); const suggestion = frozen ? undefined : suggestedFor(e,draft); const mode = lastReference[e.id] ? "last" : "best"; const { rows: references, overall } = setReferences(history, draft.id, e, mode); const catalogId = e.catalogId ?? catalog.find(c => c.name === e.name)?.id; const knownMachines = catalogId ? history.flatMap(w => w.exercises).filter(p => p.catalogId === catalogId || (!p.catalogId && p.name === e.name)).flatMap(p => p.machineId ? [p.machineId] : []) : []; const catalogEntry = catalogId ? catalog.find(c => c.id === catalogId) : undefined; return <article className="exercise-card compact-exercise-card" id={`workout-exercise-${e.id}`} aria-label={e.setup ? `${e.name}, ${e.setup}` : e.name} tabIndex={-1} key={e.id}><div className="exercise-header" onPointerDown={ev => {
              // Reorder from the header or grip, never from set-entry or other controls.
              const target = ev.target;
              if (!(target instanceof Element) || !ev.currentTarget.contains(target) || target.closest("button,input,select,textarea,a,summary,label,[contenteditable],[role=button],[role=dialog]")) return;
              beginDrag(ev, e, false);
            }}>{draft.exercises.length > 1 && <button type="button" className={"drag-handle" + (dragId === e.id ? " dragging" : "")} disabled={frozen} aria-label={`Drag to reorder ${e.name}`} onPointerDown={ev => beginDrag(ev, e, true)}><GripVertical size={17} /></button>}<span className="exercise-index">{String(index + 1).padStart(2, "0")}</span><div><ExerciseDetails exercise={e} catalogId={catalogId} equipment={catalogEntry?.equipment} note={catalogEntry?.note} knownMachines={knownMachines} suggested={suggestion} frozen={frozen} onSelect={profile => switchMachine(Date.now(),e.id,profile)} onEquipment={catalogId ? eq => updateCatalogExercise("set-equipment", catalogId, eq) : undefined} onNote={catalogId ? n => updateCatalogExercise("set-note", catalogId, n) : undefined} /></div>{(() => { const prev = bestHistoricalWeight(e.name, e.setup, e.machineId); const best = Math.max(0, ...e.sets.filter(s => isLoggedSet(s) && s.type !== "warmup").map(s => Number(s.weight) || 0)); return best > 0 && prev > 0 && best > prev ? <span className="pr-tag"><Trophy size={13} /> PR</span> : null; })()}<button className="icon-button" aria-label={`Past sessions for ${e.name}`} onClick={() => setHistoryFor(e)}><History size={16} /></button><button className="icon-button" disabled={frozen || priorSegment} aria-label={`Remove ${e.name}`} onClick={() => { if (e.sets.some(s => s.weight || s.reps)) { setRemoveEntry({ exerciseId: e.id }); return; } changeWorkout(Date.now(), { ...draft, exercises: draft.exercises.filter(x => x.id !== e.id) }); }}><X size={17} /></button></div>
                <div className="exercise-options"><button type="button" className="kind-chip" disabled={frozen} onClick={() => setKindFor(e)}>Type: {KIND_LABEL[kindOf(e)]}</button><button type="button" className={"kind-chip grip-chip" + (e.grip ? " selected" : "")} disabled={frozen} aria-label={`Grip for ${e.name}: ${e.grip ? GRIP_LABEL[e.grip] : "Not set"}`} onClick={() => setGripFor(e)}>Grip{e.grip ? `: ${GRIP_LABEL[e.grip]}` : ""}<ChevronDown size={13} aria-hidden="true" /></button></div>{index === 0 && <p className="set-hint">A set logs by itself once you enter {kindOf(e) === "time" ? "seconds" : kindOf(e) === "bodyweight" ? "reps" : kindOf(e) === "weight_time" ? "weight and seconds" : "weight and reps"}. That starts your rest timer. Tap a set number to mark it Warm-up, Drop set or Failure. Warm-ups do not count toward volume.</p>}<div className="reference-note">{overall && <strong>Best overall: {fmtSet(kindOf(e), overall)}</strong>}<span>{mode === "last" ? "Same sets from your last matching session." : kindOf(e) === "weight" ? "Best at the entered reps, or by set number if blank." : kindOf(e) === "weight_time" ? "Longest at the entered weight. If blank, heaviest by set number." : "Best by set number."}</span></div><div className="set-grid set-labels"><span>SET</span><button type="button" className="set-reference-toggle" aria-label={`${e.name}: showing ${mode === "best" ? "best historical sets. Show last session" : "last session. Show best historical sets"}`} title={mode === "best" ? "Best for each set number across completed workouts" : "Same set number from the last matching workout"} onClick={() => setLastReference(prev => ({ ...prev, [e.id]: !prev[e.id] }))}>{mode === "best" ? "BEST" : "LAST"} <RotateCcw size={11} aria-hidden="true" /></button><span>{kindOf(e) === "time" ? "TIMER" : kindOf(e) === "bodyweight" ? "BW" : "KG"}</span><span>{kindOf(e) === "time" || kindOf(e) === "weight_time" ? "SEC" : "REPS"}</span><span className="done-label">DONE</span><span /></div>
                {(() => { const labels = setLabels(e.sets); return e.sets.map((s, i) => <SwipeSet key={s.id} disabled={frozen} label={`Delete ${e.name} set ${i + 1}`} onDelete={() => { if (s.weight || s.reps) setRemoveEntry({ exerciseId: e.id, setId: s.id }); else updateExercise(Date.now(), e.id, x => ({ ...x, sets: x.sets.filter(v => v.id !== s.id) })); }}><div className={`set-grid set-row ${isLoggedSet(s) ? "set-done" : ""}`}><button type="button" className={`set-number set-type-button set-type-${s.type ?? "normal"}`} disabled={frozen} aria-label={`Set ${labels[i]} type: ${s.type ?? "normal"}. Tap to change`} onClick={() => { primeAudio(); setTypeFor({ e, s }); }}>{labels[i]}</button><span className="previous-set" aria-label={`${mode === "best" ? "Best" : "Last"} for set ${labels[i]}: ${references[i] ? fmtSet(kindOf(e), references[i]!) : "No matching set"}`}>{(() => { const pr = references[i]; return pr ? (kindOf(e) === "weight" ? `${pr.weight} × ${pr.reps}` : fmtSet(kindOf(e), pr)) : "—"; })()}</span>{kindOf(e) === "weight" || kindOf(e) === "weight_time" ? <input disabled={frozen} aria-label={`${e.name} set ${i + 1} weight in kg`} inputMode="decimal" type="text" autoComplete="off" placeholder="0" value={s.weight} maxLength={10} onFocus={ev => ev.target.select()} onChange={ev => { if (/^\d*(\.\d*)?$/.test(ev.target.value) && (ev.target.value === "" || Number(ev.target.value) <= 2000)) updateSet(Date.now(), e, s, { weight: ev.target.value }); }} /> : kindOf(e) === "bodyweight" ? <span className="bw-cell">BW</span> : <Stopwatch disabled={frozen} label={`${e.name} set ${i + 1}`} onStop={sec => updateSet(Date.now(), e, s, { weight: "0", reps: String(sec) })} />}{kindOf(e) === "weight_time" ? <span className="wt-cell"><input disabled={frozen} aria-label={`${e.name} set ${i + 1} seconds`} inputMode="numeric" type="text" autoComplete="off" placeholder="0" value={s.reps} maxLength={5} onFocus={ev => ev.target.select()} onChange={ev => { if (/^\d*$/.test(ev.target.value) && Number(ev.target.value) <= 86400) updateSet(Date.now(), e, s, { reps: ev.target.value }); }} /><Stopwatch compact disabled={frozen} label={`${e.name} set ${i + 1}`} onStop={sec => updateSet(Date.now(), e, s, { reps: String(sec) })} /></span> : <input disabled={frozen} aria-label={`${e.name} set ${i + 1} ${kindOf(e) === "time" ? "seconds" : "reps"}`} inputMode="numeric" type="text" autoComplete="off" placeholder="0" value={s.reps} maxLength={kindOf(e) === "time" ? 5 : 4} onFocus={ev => ev.target.select()} onChange={ev => { if (/^\d*$/.test(ev.target.value) && Number(ev.target.value) <= (kindOf(e) === "time" ? 86400 : 1000)) updateSet(Date.now(), e, s, kindOf(e) === "weight" || kindOf(e) === "weight_time" ? { reps: ev.target.value } : { reps: ev.target.value, weight: ev.target.value ? "0" : "" }); }} />}<span className="set-status" role="img" aria-label={isLoggedSet(s) ? "Set done. Logged automatically" : "Not done yet. Enter weight and reps and it logs by itself"}>{isLoggedSet(s) ? <span className="done-dot on"><Check size={15} strokeWidth={3} /></span> : <span className="done-dot" />}</span><button className="remove-set" disabled={frozen} aria-label={`Remove ${e.name} set ${i + 1}`} onClick={() => { if (s.weight || s.reps) setRemoveEntry({ exerciseId: e.id, setId: s.id }); else updateExercise(Date.now(), e.id, x => ({ ...x, sets: x.sets.filter(v => v.id !== s.id) })); }}><X size={13} /></button></div></SwipeSet>); })()}
                <button className="add-set" disabled={frozen || e.sets.length >= 30} onClick={() => updateExercise(Date.now(), e.id, x => ({ ...x, sets: [...x.sets, newSet()] }))}><Plus size={15} /> Add set</button>
              </article>; })}
              {!!draft.exercises.length && <button className="add-exercise" onClick={() => setPicker(true)}><Plus size={19} />Add exercise</button>}
              </fieldset>
              <div className="session-bottom"><span className={`save-label ${saveStatus !== "saved" ? "pending-save" : ""}`} aria-live="polite">{saveStatus === "saving" ? <LoaderCircle size={15} className="spin" /> : <CloudCheck size={15} />}{saveStatus === "saved" ? "All changes saved" : saveStatus === "saving" ? "Saving changes…" : "Changes not saved yet"}</span><button className="secondary-button danger-button" disabled={busy} onClick={() => setDeleteTarget(draft)}><Trash2 size={15} /> Discard session</button></div>
              {restDone !== null && !rest && <div className="rest-timer rest-over" role="alert"><Timer size={20} /><span>Rest over <strong>+{Math.floor(Math.max(0, now - restDone) / 60000)}:{String(Math.floor((Math.max(0, now - restDone) / 1000) % 60)).padStart(2, "0")}</strong></span><button type="button" onClick={() => setRestDone(null)}>Dismiss</button></div>}
              {rest && <div className="rest-timer" role="status"><Timer size={17} /><span>Rest <strong>{Math.floor(Math.max(0, rest.endsAt - now) / 60000)}:{String(Math.floor((Math.max(0, rest.endsAt - now) / 1000) % 60)).padStart(2, "0")}</strong></span><button type="button" aria-label={`Add ${restStep} seconds rest`} onClick={() => setRest({ ...rest, endsAt: rest.endsAt + restStep * 1000 })}>+{restStep}s</button><button type="button" aria-label={`Subtract ${restStep} seconds rest`} onClick={() => setRest(r => r && (r.endsAt - restStep * 1000 > Date.now() ? { ...r, endsAt: r.endsAt - restStep * 1000 } : null))}>−{restStep}s</button><button type="button" onClick={() => setRest(null)}>Skip</button></div>}
            </> : <>
              <NextWorkoutCard history={history} routines={routines} catalog={catalog} catalogReady={catalogReady} owner={account?.email} onStart={startCoachWorkout} />
              <section className="start-panel"><h2>{history.length ? "Ready for your next set?" : "Your first set starts here."}</h2><div className="start-name-row"><input aria-label="Workout name" type="text" maxLength={80} placeholder="Name your workout" value={customTitle} onChange={e => setCustomTitle(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { start(Date.now(), undefined, undefined, customTitle); setCustomTitle(""); } }} /><button className="primary-button" onClick={() => { start(Date.now(), undefined, undefined, customTitle); setCustomTitle(""); }}><Plus size={17} /> Start</button></div><div className="template-list">{history.length > 0 && <button className="template-row repeat-row" onClick={() => start(Date.now(), history[0])}><RotateCcw size={20} /><span className="repeat-text"><span className="template-row-label">Repeat last</span><strong>{history[0].name}</strong></span></button>}{routines.map(t => <button key={t.id} className="template-row" onClick={() => startRoutine(t)}><Dumbbell size={20} /><span>{t.name}</span></button>)}<button type="button" className="template-row edit-routines" onClick={() => setRoutineOpen(true)}><Pencil size={20} /><span>Edit routines</span></button></div></section>
              <div className="section-heading"><h2>Recent workouts</h2>{!!history.length && <button className="text-button" onClick={() => setTab("history")}>View all <ChevronRight size={15} /></button>}</div>
              {history.length ? history.slice(0, 3).map(w => <div className="recent-workout" key={w.id}><button className="recent-main" onClick={() => setDetail(w)}><span className="workout-icon"><Dumbbell size={20} /></span><span><strong>{w.name}</strong><span>{date(w.startedAt)} · {completedSets(w).length} sets · {number(volume(w))} kg</span></span></button><button className="repeat-button" onClick={() => start(Date.now(), w)}><RotateCcw size={16} /> Repeat</button></div>) : <div className="panel history-empty"><History size={23} /><p>No workouts yet.<span>Your completed sessions will appear here.</span></p></div>}
            </>}
          </section><aside className={`training-aside ${draft ? "in-session" : ""}`}><section className="summary-panel"><p className="eyebrow">{draft ? "THIS SESSION" : "LAST 7 DAYS"}</p><div className="big-stat"><strong>{draft ? currentSets : thisWeek.length}</strong><span>{draft ? `of ${plannedSets} ${plannedSets === 1 ? "set" : "sets"} logged` : "workouts completed"}</span></div><div className="summary-line"><span>{draft ? "Exercises" : "Sets logged"}</span><strong>{draft ? draft.exercises.filter(e => e.sets.some(isLoggedSet)).length : thisWeek.reduce((n, w) => n + completedSets(w).length, 0)}</strong></div><div className="summary-line"><span>Volume</span><strong>{number(draft ? volume(draft) : thisWeek.reduce((n, w) => n + volume(w), 0))}<small> kg</small></strong></div><p className="metric-note">Volume counts logged sets.</p></section></aside></div>
        </TabsContent>
        <TabsContent value="food"><FoodDiary /></TabsContent>
        <TabsContent value="history"><div className="section-title"><div><p className="eyebrow">THE WORK YOU PUT IN</p><h2>Workout history</h2></div><span className="count-label">{history.length} sessions</span></div>{!history.length ? <div className="panel empty"><History size={34} /><h2>A clean slate.</h2><p>Finish a workout to add it to your history.</p><button className="primary-button" onClick={() => draft ? setTab("workout") : start(Date.now())}>{draft ? "Resume workout" : "Start a workout"}</button></div> : <div className="history-grid">{history.map(w => <article className="history-card" key={w.id}><div className="history-card-top"><span>{date(w.startedAt)}</span><Dumbbell size={20} /></div><button className="history-title" onClick={() => setDetail(w)}>{w.name}<ChevronRight size={18} /></button><p className="history-exercises">{w.exercises.filter(e => e.sets.some(s => s.done)).map(e => e.name).join(" · ")}</p><div className="history-metrics"><span><strong>{completedSets(w).length}</strong> {completedSets(w).length === 1 ? "set" : "sets"}</span><span><strong>{number(volume(w))}</strong> kg volume</span></div><div className="history-actions"><button className="text-button" onClick={() => setDetail(w)}>View session</button><button className="repeat-button" onClick={() => start(Date.now(), w)}><RotateCcw size={15} />Repeat</button></div></article>)}</div>}</TabsContent>
        <TabsContent value="machines"><div className="section-title"><div><p className="eyebrow">YOUR EQUIPMENT, ON RECORD</p><h2>Machines</h2></div><span className="count-label">{getMachines().length} machines</span></div><ExerciseReview catalog={catalog} onCatalog={setCatalog} /><MachinesManager catalog={catalog} /></TabsContent>
        <TabsContent value="progress"><div className="section-title"><div><p className="eyebrow">BUILDING YOUR BASELINE</p><h2>Your progress</h2></div><span className="count-label">{totalSets} sets on record</span></div>{!trackedNames.length ? <div className="panel empty"><TrendingUp size={36} /><h2>Your baseline comes first.</h2><p>Complete your first workout to see your lifting history here.</p><button className="primary-button" onClick={() => draft ? setTab("workout") : start(Date.now())}>{draft ? "Resume workout" : "Start a workout"}</button></div> : <div className="progress-panel"><div className="progress-heading"><div><p className="eyebrow">EXERCISE</p><Select value={selectedProgress} onValueChange={v => { setProgressName(v); setProgressSetup(""); }}><SelectTrigger className="exercise-select" aria-label="Exercise progress"><SelectValue /></SelectTrigger><SelectContent>{trackedNames.map(n => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent></Select>{setupScoped && <label>Machine / setup <select aria-label="Progress machine or setup" value={selectedSetup} onChange={e => setProgressSetup(e.target.value)}>{!hasUntaggedProgress && <option value="">Choose a machine</option>}{groups.map(([id, label]) => { const machine = id.startsWith("@machine:") ? getMachines().find(x => x.id === id.slice(9)) : undefined; return <option key={id} value={id}>{machine ? machineName(machine) : label}{id && !id.startsWith("@machine:") ? " (saved label)" : ""}</option>; })}</select></label>}</div><span className="chart-legend"><i /> {progKind === "weight" ? "Heaviest completed set" : "Best completed set"}</span></div>{canRankSetup && points.length > 0 && <><div className="progress-stats"><div><span>{progKind === "weight" ? "Best weight" : "Best set"}</span><strong>{setupScoped ? String(Math.max(...points.map(p => p.weight))) : number(Math.max(...points.map(p => p.weight)))} <small>{progKind === "weight" ? "kg" : progUnit}</small></strong></div><div><span>{progKind === "weight" ? "Latest set at top weight" : "Latest best"}</span><strong>{progKind === "weight" ? <>{points.at(-1)?.weight} <small>kg ×</small> {points.at(-1)?.reps}</> : <>{points.at(-1)?.weight} <small>{progUnit}</small></>}</strong></div><div><span>Sessions logged</span><strong>{points.length}</strong></div></div>{points.length > 1 && points.at(-1)!.weight > Math.max(...points.slice(0, -1).map(p => p.weight)) && <p className="pr-badge"><TrendingUp size={14} /> New personal best</p>}<ProgressChart points={points} unit={progKind === "weight" ? "" : progUnit} /></>}<p className="metric-note">{setupScoped ? (selectedSetup ? "Displayed load on the selected setup only. " : (hasUntaggedProgress ? "Untagged baseline only; setup is unknown. Listed for reference, not a progress comparison. " : "Choose a machine to compare its sets. ")) : ""}{canRankSetup ? "Heaviest weight per completed session. Compare reps too: a heavier set with fewer reps is not automatically an improvement." : ""}</p><div className="progress-table"><div className="progress-table-row progress-table-head"><span>SESSION</span><span>TOP SET</span><span>SETS</span></div>{[...points].reverse().map(p => <div className="progress-table-row" key={p.id}><span>{date(p.date)}</span><strong>{progKind === "weight" ? `${p.weight} kg × ${p.reps}` : `${p.weight} ${progUnit}`}</strong><span>{p.sets}</span></div>)}</div></div>}</TabsContent>
        </>}
      </Tabs>
      
    </main>
    <Dialog open={picker} onOpenChange={v => { if (!catalogBusy) setPicker(v); }}>
      <DialogContent ref={exerciseDialog} className="stackd-dialog exercise-dialog sheet-dialog" onOpenAutoFocus={event => { event.preventDefault(); exerciseDialog.current?.focus(); }}
       >
        <DialogHeader><DialogTitle>Add an exercise</DialogTitle><DialogDescription>Tap a movement to add a new block.</DialogDescription></DialogHeader>
        {catalogError && <p role="alert" className="catalog-message">{catalogError} {!catalogReady && <button className="text-button" onClick={() => void loadCatalog()}>Retry</button>}</p>}
        <Command className="exercise-search" label="Add an exercise" shouldFilter={false}>
          <CommandInput placeholder="Search or name a new exercise…" aria-label="Search exercises" value={customName} maxLength={80} disabled={catalogBusy || !catalogReady} onValueChange={v => { setCustomName(v); setConfirmDifferent(false); setCatalogError(""); }} />
          <CommandList>
            <CommandEmpty>{catalogReady ? "No matching exercise found." : "Loading exercise database…"}</CommandEmpty>
            {matches.slice(0, 60).map(({ exercise }) => (<CommandItem disabled={catalogBusy} className="exercise-picker-option" key={exercise.id} value={exercise.id} onSelect={() => addExercise(Date.now(), exercise)}><span>{exercise.name}</span><Plus size={18} aria-hidden="true" /></CommandItem>))}
          </CommandList>
        </Command>
        {customName.trim() && catalogReady && <div className="catalog-create">
          {exactMatch ? <p>This exercise already exists. Select it above.</p> : <>
            {!!similarMatches.length && <><p>Similar names already exist. Select one above if it is the same movement and equipment.</p><label className="catalog-confirm"><input type="checkbox" checked={confirmDifferent} disabled={catalogBusy} onChange={e => setConfirmDifferent(e.target.checked)} /> This is a different exercise, not a spelling variation.</label></>}
            {!similarMatches.length && <p>Not listed? Include the movement and equipment in its name.</p>}
            <div className="kind-pick" role="radiogroup" aria-label="Exercise type">{(["weight", "bodyweight", "time", "weight_time"] as ExerciseKind[]).map(k => <button key={k} type="button" role="radio" aria-checked={(kindChoice ?? inferKind(customName)) === k} className={(kindChoice ?? inferKind(customName)) === k ? "on" : ""} disabled={catalogBusy} onClick={() => setKindChoice(k)}>{KIND_LABEL[k]}</button>)}</div>
            <button className="primary-button" disabled={catalogBusy || customName.trim().length < 3 || (!!similarMatches.length && !confirmDifferent)} onClick={() => void createExercise()}>{catalogBusy ? "Saving…" : `Create “${customName.trim()}” & add`}</button>
          </>}
        </div>}
      </DialogContent>
    </Dialog>
    {editTarget && <EditWorkout workout={editTarget} onClose={() => setEditTarget(null)} onSaved={saved => { setWorkouts(prev => prev.map(w => w.id === saved.id ? saved : w)); revisions.current[saved.id] = saved.revision; setEditTarget(null); setDetail(saved); toast.success("Workout updated."); }} />}
    <Dialog open={finishOpen} onOpenChange={v => { if (!busy) setFinishOpen(v); }}><DialogContent className="stackd-dialog sheet-dialog finish-sheet"><DialogHeader><DialogTitle>Finish this workout?</DialogTitle><DialogDescription>{currentSets} completed {currentSets === 1 ? "set" : "sets"} · {draft ? number(volume(draft)) : 0} kg volume. Sets with valid weight and reps count automatically.</DialogDescription></DialogHeader>{plannedSets > currentSets && <p className="muted">{plannedSets - currentSets} empty or incomplete rows will not count.</p>}<button className="primary-button" disabled={busy} onClick={() => void finish(Date.now())}>{busy ? "Saving workout…" : "Finish & save"}<Check size={18} /></button></DialogContent></Dialog>
    <Dialog open={!!detail} onOpenChange={v => { if (!v) setDetail(null); }}><DialogContent className="stackd-dialog detail-dialog sheet-dialog"><DialogHeader><DialogTitle>{detail?.name}</DialogTitle><DialogDescription>{detail && date(detail.startedAt)} · {detail && completedSets(detail).length} sets · {detail && number(volume(detail))} kg volume</DialogDescription></DialogHeader><div className="detail-list">{detail?.exercises.filter(e => e.sets.some(s => s.done)).map(e => <div key={e.id}><div className="exercise-title-line"><h3>{e.name}{detail && (() => { const prev = bestHistoricalWeight(e.name, e.setup, e.machineId, detail.startedAt); const best = Math.max(0, ...e.sets.filter(s => s.done && s.type !== "warmup").map(s => Number(s.weight) || 0)); return best > 0 && prev > 0 && best > prev ? <em className="pr-tag"><Trophy size={13} /> PR</em> : null; })()}{e.grip && <small> · {GRIP_LABEL[e.grip]}</small>}{hasSetupGroups(history, e.name) && <small> · {e.setup ?? "Untagged baseline"}{e.setup && !e.machineId ? " (saved label)" : ""}</small>}</h3><MachineThumbnail id={e.machineId} label={e.setup} /></div>{(() => { const ds = e.sets.filter(s => s.done); const lb = setLabels(ds); return ds.map((s, i) => <p key={s.id}><span>{setTypeTag(s.type) ? <><em className={`set-type-tag set-type-${s.type}`}>{setTypeTag(s.type)}</em> {s.type === "warmup" ? "Warm-up" : s.type === "drop" ? "Drop set" : "Failure"}</> : `Set ${lb[i]}`}</span><strong>{fmtSet(kindOf(e), s)}</strong><Check size={15} /></p>); })()}</div>)}</div><button className="secondary-button" onClick={() => { if (detail) { setEditTarget(detail); setDetail(null); } }}><Pencil size={15} /> Edit workout</button><button className="primary-button" onClick={() => detail && start(Date.now(), detail)}><RotateCcw size={17} /> Repeat workout</button><button className="text-button danger" onClick={() => { setDeleteTarget(detail); setDetail(null); }}><Trash2 size={15} />Delete workout</button></DialogContent></Dialog>
    <RoutineEditor open={routineOpen} onClose={() => setRoutineOpen(false)} routines={routines} catalogNames={catalog.map(c => c.name)} defaultFor={routineDefault}
      onSave={(id, name, exercises) => updateSaved(prev => [...prev.filter(r => r.id !== id), { id, name, exercises }])}
      onReset={id => updateSaved(prev => prev.filter(r => r.id !== id))}
      onDelete={id => updateSaved(prev => prev.filter(r => r.id !== id))}
      onCreate={name => { const id = "custom-" + crypto.randomUUID(); updateSaved(prev => [...prev, { id, name, exercises: [] }]); return id; }} />
    <Drawer open={!!gripFor} onOpenChange={v => { if (!v) setGripFor(null); }}><DrawerContent className="sheet">
      <DrawerHeader><DrawerTitle>Grip type</DrawerTitle><DrawerDescription>{gripFor?.name}. Optional. Applies to the sets on this exercise card.</DrawerDescription></DrawerHeader>
      <div className="sheet-body grip-choices" role="group" aria-label="Grip options">
        {([undefined, ...gripSchema.options] as (Grip | undefined)[]).map(grip => <button key={grip ?? "unset"} type="button" className={"chip-choice" + (gripFor?.grip === grip ? " on" : "")} aria-pressed={gripFor?.grip === grip} onClick={() => gripFor && chooseGrip(gripFor.id, grip)}>{grip ? GRIP_LABEL[grip] : "Not set"}</button>)}
      </div>
    </DrawerContent></Drawer>
    <Drawer open={!!kindFor} onOpenChange={v => { if (!v) setKindFor(null); }}><DrawerContent className="sheet"><DrawerHeader><DrawerTitle>{kindFor?.name}</DrawerTitle><DrawerDescription>How this exercise is logged. Existing sets keep their numbers.</DrawerDescription></DrawerHeader><div className="sheet-body kind-list">{(["weight", "bodyweight", "time", "weight_time"] as ExerciseKind[]).map(k => <button key={k} type="button" className={"routine-pick" + (kindFor && kindOf(kindFor) === k ? " on" : "")} onClick={() => kindFor && changeKind(kindFor, k)}><b>{KIND_LABEL[k]}</b><small>{k === "weight" ? "Kg and reps. Counts toward volume." : k === "bodyweight" ? "Reps only. No volume." : k === "weight_time" ? "Kg plus seconds, stopwatch or typed. Not added to kg volume." : "Seconds, with a stopwatch or typed in. No volume."}</small></button>)}</div></DrawerContent></Drawer>
    <Drawer open={!!typeFor} onOpenChange={v => { if (!v) setTypeFor(null); }}><DrawerContent className="sheet"><DrawerHeader><DrawerTitle>Set type</DrawerTitle><DrawerDescription>{typeFor?.e.name}. Warm-ups do not count toward volume or PRs.</DrawerDescription></DrawerHeader><div className="sheet-body type-list">{([[undefined, "Normal", "A regular working set.", ""], ["warmup", "Warm-up", "Light set to prepare. Not counted in volume or PRs.", "W"], ["drop", "Drop set", "Cut the weight right after a hard set and keep going.", "D"], ["failure", "Failure", "Went until you could not do another rep.", "F"]] as const).map(([t, label, desc, tag]) => <button key={label} type="button" className={"type-option" + ((typeFor?.s.type ?? undefined) === t || (!t && (!typeFor?.s.type || typeFor.s.type === "normal")) ? " on" : "")} onClick={() => { if (typeFor) updateSet(Date.now(), typeFor.e, typeFor.s, { type: t as LiftSet["type"] }); setTypeFor(null); }}><span className="type-tag">{tag || "1"}</span><span><b>{label}</b><small>{desc}</small></span></button>)}</div></DrawerContent></Drawer>
    <Drawer open={!!historyFor} onOpenChange={v => { if (!v) setHistoryFor(null); }}><DrawerContent className="sheet"><DrawerHeader><DrawerTitle>{historyFor?.name}</DrawerTitle><DrawerDescription>Past sessions{historyFor?.setup ? ` · ${historyFor.setup}` : ""}</DrawerDescription></DrawerHeader><div className="sheet-body"><div className="sheet-list">{historyFor && (() => { const rows = history.filter(w => w.completedAt).map(w => ({ w, es: w.exercises.filter(x => sameName(x.name, historyFor.name) && setupIdentity(x.setup, x.machineId) === setupIdentity(historyFor.setup, historyFor.machineId)) })).filter(r => r.es.some(x => x.sets.some(s => s.done))); if (!rows.length) return <p className="sheet-empty">No past sessions for this exercise yet.</p>; return rows.slice(0, 10).map(({ w, es }) => <div className="sheet-row history-row" key={w.id}><span className="sheet-text"><b>{w.name}</b><small>{date(w.startedAt)}</small></span><span className="history-row-sets">{es.flatMap(x => x.sets.filter(s => s.done)).map(s => <span key={s.id}><strong>{kindOf(es[0]) === "weight" ? `${s.weight} × ${s.reps}` : fmtSet(kindOf(es[0]), s)}</strong>{setTypeTag(s.type) ? <em className={`set-type-tag set-type-${s.type}`}>{setTypeTag(s.type)}</em> : null}</span>)}</span></div>); })()}</div></div></DrawerContent></Drawer>
    <Drawer open={settingsOpen} onOpenChange={setSettingsOpen}><DrawerContent className="sheet"><DrawerHeader><DrawerTitle>Settings</DrawerTitle><DrawerDescription>The rest timer starts by itself when you log a set.</DrawerDescription></DrawerHeader><div className="sheet-body">{account && <><p className="eyebrow">ACCOUNT</p><div className="account-row"><span className="sheet-text"><b>{account.name}</b>{account.name !== account.email && <span className="muted">{account.email}</span>}</span><a className="secondary-button" href={account.signOutHref}>Sign out</a></div></>}<p className="eyebrow">DEFAULT REST</p><div className="chip-grid">{[60, 90, 120, 180].map(v => <button key={v} type="button" className={"chip-choice" + (restDuration === v ? " on" : "")} onClick={() => { setRestDuration(v); try { localStorage.setItem("stackd.rest-duration.v1", String(v)); } catch { /* optional storage */ } }}>{Math.floor(v / 60)}:{String(v % 60).padStart(2, "0")}</button>)}</div>
  <label className="sheet-search"><input inputMode="numeric" key={restDuration} defaultValue={restDuration} aria-label="Custom default rest in seconds" onChange={e => { const v = Number(e.target.value); if (/^\d+$/.test(e.target.value) && v >= 5 && v <= 3600) { setRestDuration(v); try { localStorage.setItem("stackd.rest-duration.v1", String(v)); } catch { /* optional storage */ } } }} /><span className="muted">seconds, your own default</span></label>
  <p className="eyebrow">TIMER +/− STEP</p>
  <div className="chip-grid">{[5, 10, 15, 30].map(v => <button key={v} type="button" className={"chip-choice" + (restStep === v ? " on" : "")} onClick={() => { setRestStep(v); try { localStorage.setItem("stackd.rest-step.v1", String(v)); } catch { /* optional storage */ } }}>{v}s</button>)}</div>
  {!!draft?.exercises.length && <><p className="eyebrow">REST PER EXERCISE (SECONDS)</p><div className="sheet-list">{draft.exercises.filter((e, i, l) => !l.slice(0, i).some(p => sameBlock(p, e))).map(e => { const k = e.catalogId ?? "name:" + e.name.toLowerCase(); return <label className="sheet-row rest-override" key={e.id}><span className="sheet-text"><b>{e.name}</b></span><input inputMode="numeric" placeholder={String(restDuration)} aria-label={`Rest seconds for ${e.name}`} value={restOverrides[k] ?? ""} onChange={ev => { const v = ev.target.value; const next = { ...restOverrides }; if (v === "") delete next[k]; else if (/^\d+$/.test(v) && Number(v) >= 5 && Number(v) <= 3600) next[k] = Number(v); setRestOverrides(next); }} /></label>; })}</div></>}<button className="secondary-button" onClick={() => { void exportLog(); }}><Download size={16} /> Export workout log</button></div></DrawerContent></Drawer>
    <AlertDialog open={!!removeEntry} onOpenChange={v => { if (!v) setRemoveEntry(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Remove {removeEntry?.setId ? "this set" : "this exercise"}?</AlertDialogTitle><AlertDialogDescription>This removes its entered weights and reps from this session.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep it</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => { if (draft && removeEntry) { const target = removeEntry; if (target.setId) updateExercise(Date.now(), target.exerciseId, e => ({ ...e, sets: e.sets.filter(s => s.id !== target.setId) })); else changeWorkout(Date.now(), { ...draft, exercises: draft.exercises.filter(e => e.id !== target.exerciseId) }); } setRemoveEntry(null); }}>Remove</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <AlertDialog open={!!deleteTarget} onOpenChange={v => { if (!v && !busy) setDeleteTarget(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete this workout?</AlertDialogTitle><AlertDialogDescription>This permanently removes “{deleteTarget?.name}” and its sets from your log and progress. Export your log first if you want a copy.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy}>Keep workout</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={busy} onClick={e => { e.preventDefault(); void removeWorkout(); }}>{busy ? "Deleting…" : "Delete workout"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>;
}

function SwipeSet({ disabled, onDelete, label, children }: { disabled?: boolean; onDelete: () => void; label: string; children: ReactNode }) {
  const [dx, setDx] = useState(0);
  const [tracking, setTracking] = useState(false);
  const start = useRef<{ x: number; y: number; base: number } | null>(null);
  const tracked = useRef(false);
  const down = (ev: React.PointerEvent<HTMLDivElement>) => { if (disabled || (ev.target as HTMLElement).closest("input,button,select,a")) return; start.current = { x: ev.clientX, y: ev.clientY, base: dx }; tracked.current = false; };
  const move = (ev: React.PointerEvent<HTMLDivElement>) => {
    const s = start.current; if (!s) return;
    const ddx = ev.clientX - s.x, ddy = ev.clientY - s.y;
    if (!tracked.current) {
      if (Math.abs(ddx) > 10 && Math.abs(ddx) > Math.abs(ddy) * 1.3) { tracked.current = true; setTracking(true); try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch { /* capture optional */ } }
      else if (Math.abs(ddy) > 10) { start.current = null; return; } else return;
    }
    setDx(Math.max(-88, Math.min(0, s.base + ddx)));
  };
  const up = () => { if (!start.current) return; start.current = null; setTracking(false); if (tracked.current) setDx(v => (v < -48 ? -88 : 0)); tracked.current = false; };
  return <div className="swipe-row">
    <button type="button" className="swipe-delete" tabIndex={dx ? 0 : -1} aria-label={label} onClick={() => { setDx(0); onDelete(); }}><Trash2 size={18} /></button>
    <div className="swipe-content" style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: tracking ? "none" : undefined }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>{children}</div>
  </div>;
}

function ProgressChart({ points, unit = "" }: { points: ReturnType<typeof progressPoints>; unit?: string }) {
  const shown = points.slice(-20), max = Math.max(1, ...shown.map(p => p.weight)) * 1.15;
  const coords = shown.map((p, i) => ({ x: shown.length === 1 ? 330 : 50 + i / (shown.length - 1) * 560, y: 185 - p.weight / max * 145, ...p }));
  return <div className="chart"><svg viewBox="0 0 650 230" role="img" aria-label={`Heaviest completed weight per session for the latest ${shown.length} sessions. Exact values are listed below.`}>{[0, .5, 1].map(v => <g key={v}><line x1="50" x2="610" y1={185 - v * 145} y2={185 - v * 145} stroke="#292d2c" strokeDasharray="4 5" /><text x="40" y={190 - v * 145} textAnchor="end" fill="#969e9a" fontSize="12">{Math.round(v * max)}</text></g>)}{coords.length > 1 && <polyline points={coords.map(p => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#00d5ff" strokeWidth="3" strokeLinejoin="round" />}{coords.map(p => <circle key={p.id} cx={p.x} cy={p.y} r="5" fill="#00d5ff"><title>{date(p.date)}: {unit ? `${p.weight} ${unit}` : `${p.weight} kg × ${p.reps}`}</title></circle>)}<text x="50" y="216" fill="#969e9a" fontSize="12">{shown[0] && date(shown[0].date)}</text>{shown.length > 1 && <text x="610" y="216" textAnchor="end" fill="#969e9a" fontSize="12">{date(shown.at(-1)!.date)}</text>}</svg>{points.length === 1 && <p className="chart-caption">Baseline recorded. Your next session adds the next point.</p>}</div>;
}
