import { z } from "zod";

const PREFIX = "stackd.preview.reference.v1:";
const ID = z.string().uuid();
const text = z.string().trim().min(1).max(80);
export const machineSchema = z.object({ id: ID, gym: z.string().trim().max(80), name: text }).strict().refine(m => m.gym.length + (m.gym ? 3 : 0) + m.name.length <= 80, { message: "Gym and machine names together must fit 80 characters." });
export const noteSchema = z.string().trim().max(600);
const jpeg = (max: number) => z.string().max(max).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/);
export const photoSchema = z.object({ thumb: jpeg(28_000), full: jpeg(220_000) }).strict();
export type Machine = z.infer<typeof machineSchema>;
export type Photo = z.infer<typeof photoSchema>;
type Store = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;
const catalogKey = z.string().min(1).max(120).regex(/^[a-zA-Z0-9_-]+$/);
const get = <T>(s: Store, key: string, schema: z.ZodType<T>): T | undefined => {
  const raw = s.getItem(PREFIX + key);
  return raw === null ? undefined : schema.parse(JSON.parse(raw));
};
function write<T>(s: Store, key: string, schema: z.ZodType<T>, value: T) {
  const encoded = JSON.stringify(schema.parse(value));
  s.setItem(PREFIX + key, encoded);
  if (s.getItem(PREFIX + key) !== encoded) throw new Error("Storage did not confirm the save.");
}
export const readNote = (s: Store, id: string) => get(s, "note:" + catalogKey.parse(id), noteSchema) ?? "";
export function saveNote(s: Store, id: string, note: string) {
  const key = "note:" + catalogKey.parse(id);
  const clean = noteSchema.parse(note);
  if (!clean) s.removeItem(PREFIX + key); else write(s, key, noteSchema, clean);
  if (readNote(s, id) !== clean) throw new Error("Storage did not confirm the note.");
  return clean;
}
function suffixes(s: Store, cat: string) {
  const base = PREFIX + cat + ":";
  return Array.from({ length: s.length }, (_, i) => s.key(i)).filter(k => k?.startsWith(base)).map(k => k!.slice(base.length)).sort();
}
export function readMachines(s: Store): Machine[] {
  return suffixes(s, "machine").map(id => {
    const machine = get(s, "machine:" + ID.parse(id), machineSchema);
    if (!machine || machine.id !== id) throw new Error("Machine record and ID do not match.");
    return machine;
  }).sort((a, b) => machineLabel(a).localeCompare(machineLabel(b)));
}
export const machineLabel = (m: Machine) => m.gym ? m.gym + " / " + m.name : m.name;
export function saveMachine(s: Store, fields: { gym?: string; name: string }, id?: string) {
  const all = readMachines(s);
  if (id && !all.some(m => m.id === id)) throw new Error("Machine no longer exists.");
  const m = machineSchema.parse({ id: id ?? crypto.randomUUID(), ...fields, gym: fields.gym ?? "" });
  if (all.some(x => x.id !== m.id && machineLabel(x).toLowerCase() === machineLabel(m).toLowerCase())) throw new Error("That gym and machine name already exists.");
  write(s, "machine:" + m.id, machineSchema, m);
  return m;
}
export function readPhoto(s: Store, id: string) {
  return get(s, "photo:" + ID.parse(id), photoSchema);
}
const thumbnailSchema = photoSchema.shape.thumb;
export function readPhotoThumbnail(s: Store, id: string) {
  const machine = ID.parse(id);
  // Schema v1 photos remain readable. New saves have a bounded separate projection,
  // so mounted cards don't load or decode the full photograph.
  let cached;
  try { cached=get(s,"photo-thumb:"+machine,thumbnailSchema); } catch { /* Preserve legacy/authoritative reads. */ }
  return cached ?? readPhoto(s,machine)?.thumb;
}
export const photoChangeEvent="stackd-machine-photo-change";
export function savePhoto(s: Store, id: string, image: Photo | null) {
  const machine=ID.parse(id), key="photo:"+machine, tile="photo-thumb:"+machine;
  if (!get(s, "machine:" + machine, machineSchema)) throw new Error("Machine no longer exists.");
  const valid=image===null?null:photoSchema.parse(image);
  s.removeItem(PREFIX+tile); // never show an old projection after a replacement.
  if (valid===null) {
    s.removeItem(PREFIX + key);
    if (s.getItem(PREFIX + key) !== null) throw new Error("Storage did not confirm removal.");
  } else write(s,key,photoSchema,valid);
  if(valid) {try{write(s,tile,thumbnailSchema,valid.thumb);}catch{/* quota: authoritative photo remains available */}}
  if(typeof window!=="undefined")window.dispatchEvent(new Event(photoChangeEvent));
}
const connectionSchema = z.object({ catalogId: catalogKey, machineId: ID }).strict();
export function readExerciseMachines(s: Store, catalogId: string): string[] {
  const id = catalogKey.parse(catalogId);
  return suffixes(s, "link").filter(key => key.startsWith(id + ":")).map(key => {
    const link = get(s, "link:" + key, connectionSchema);
    if (!link || key !== link.catalogId + ":" + link.machineId) throw new Error("Saved machine association did not match its key.");
    return link.machineId;
  });
}
export function linkExerciseMachine(s: Store, catalogId: string, machineId: string) {
  const link = connectionSchema.parse({ catalogId, machineId });
  if (!get(s, "machine:" + link.machineId, machineSchema)) throw new Error("Machine profile no longer exists.");
  write(s, "link:" + link.catalogId + ":" + link.machineId, connectionSchema, link);
}
export function exportReference(s: Store) {
  const notes = suffixes(s, "note").map(id => ({ catalogId: id, note: readNote(s, id) }));
  const machines = readMachines(s);
  const photos = suffixes(s, "photo").map(id => {
    if (!machines.some(m => m.id === id)) throw new Error("Photo without a machine; export has been stopped.");
    const photo = readPhoto(s, id);
    if (!photo) throw new Error("Photo record changed during export.");
    return { machineId: id, ...photo };
  });
  const exerciseMachines = suffixes(s, "link").map(key => {
    const link = get(s, "link:" + key, connectionSchema);
    if (!link || key !== link.catalogId + ":" + link.machineId || !machines.some(m => m.id === link.machineId)) throw new Error("Machine association is missing its profile; export stopped.");
    return link;
  });
  return { version: 1, storage: "preview-browser-local", notes, machines, photos, ...(exerciseMachines.length ? { exerciseMachines } : {}) } as const;
}
export async function compressPhoto(file: File): Promise<Photo> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 15_000_000) {
    throw new Error("Choose a JPEG, PNG or WebP image under 15 MB. For HEIC, choose a JPEG copy.");
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await Promise.race([img.decode(), new Promise((_, reject) => setTimeout(() => reject(new Error("This image could not be resized safely.")), 10_000))]);
    if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 50_000_000)
      throw new Error("This image could not be resized safely.");
    const attempt = (max: number, quality: number) => {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Image resizing is not available here.");
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", quality);
    };
    const make = (limit: number, steps: [number, number][]) => {
      let result = "";
      for (const [max, quality] of steps) {
        result = attempt(max, quality);
        if (result.length <= limit) return result;
      }
      throw new Error("The compressed photo is too large for Stackd. Try cropping it first.");
    };
    return photoSchema.parse({ thumb: make(28_000, [[104, .65], [104, .5], [88, .45], [72, .4]]), full: make(220_000, [[800, .65], [800, .5], [640, .45], [512, .4]]) });
  } finally { URL.revokeObjectURL(url); }
}
