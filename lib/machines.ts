import { z } from "zod";
import { squash, similarity, AUTO_MERGE, SUGGEST } from "./catalog-cleanup";

const jpeg = (max: number) => z.string().max(max).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/);
export const photoSchema = z.object({ thumb: jpeg(40_000), full: jpeg(300_000) }).strict();
export const machineInput = z.object({
  id: z.string().uuid().optional(),
  gym: z.string().trim().max(80).default(""),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(400).default(""),
  notes: z.string().trim().max(600).default(""),
  revision: z.number().int().positive().optional(),
  photo: photoSchema.nullable().optional(), // undefined keeps the photo, null removes it
  confirmDifferent: z.boolean().optional(),
}).strict();
export type MachineInput = z.infer<typeof machineInput>;
export type MachineRow = { id: string; gym: string; name: string; description: string; notes: string; revision: number; hasPhoto: boolean; thumb: string | null };

/** Normalise "Dumbell", "dumbbell ", "Cable  close" the same way so typos and spacing do not make a second machine. */
export function machineKey(name: string): string {
  return squash(name).replace(/\bdumbell\b/g, "dumbbell").replace(/\bpulleys\b/g, "pulley").replace(/\bcables\b/g, "cable");
}
export function similarMachines<T extends { id: string; gym: string; name: string }>(name: string, gym: string, all: T[], selfId?: string) {
  const key = machineKey(name);
  return all.filter(m => m.id !== selfId).map(m => ({ m, s: machineKey(m.name) === key && m.gym.toLowerCase() === gym.toLowerCase() ? 1 : similarity(machineKey(m.name), key) }))
    .filter(x => x.s >= SUGGEST).sort((a, b) => b.s - a.s).map(x => ({ machine: x.m, score: x.s, exact: x.s >= 1, autoMerge: x.s >= AUTO_MERGE }));
}
