import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import convertHeic from "heic-convert";
import { getSessionUser } from "@/server/auth/session";
import { db } from "@/server/db";

export const runtime = "nodejs";

const MAX_IMAGE_BYTES = 60 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const IMAGE_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/heic",
  "image/heif", "image/avif", "image/tiff", "image/bmp",
]);
const VIDEO_EXTENSIONS: Record<string, string> = {
  "video/mp4": ".mp4",
  "video/quicktime": ".mov",
  "video/webm": ".webm",
  "video/x-m4v": ".m4v",
};

/** Nahraje technickou fotku cviku přímo z mobilní galerie trenéra. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user || (!user.trainerId && !user.clientId)) return Response.json({ error: "Přihlaste se." }, { status: 401 });

  const { id } = await context.params;
  const exercise = await db.exercise.findFirst({
    where: { id, ...(user.trainerId ? { trainerId: user.trainerId } : { trainer: { clients: { some: { id: user.clientId! } } } }) },
    select: { id: true },
  });
  if (!exercise) return Response.json({ error: "Cvik nebyl nalezen." }, { status: 404 });

  const formData = await request.formData();
  const file = formData.get("image");
  const templateId = formData.get("templateId");
  const workoutId = formData.get("workoutId");
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ error: "Vyberte fotku z galerie." }, { status: 400 });
  }
  if (!user.clientId && (typeof templateId !== "string" || !templateId)) {
    return Response.json({ error: "Chybí trénink klienta." }, { status: 400 });
  }
  const template = user.clientId ? await db.workout.findFirst({
    where: { id: typeof workoutId === "string" ? workoutId : "", clientId: user.clientId, exercises: { some: { exerciseId: id } } },
    select: { clientId: true },
  }) : await db.workoutTemplate.findFirst({
    where: { id: templateId as string, trainerId: user.trainerId! },
    select: { clientId: true },
  });
  if (!template?.clientId) {
    return Response.json({ error: "Fotky lze přidat jen do tréninku konkrétního klienta." }, { status: 400 });
  }
  const isImage = IMAGE_TYPES.has(file.type);
  const videoExtension = VIDEO_EXTENSIONS[file.type];
  if (!isImage && !videoExtension) {
    return Response.json({ error: "Vyberte fotku nebo video z galerie telefonu." }, { status: 400 });
  }
  if (isImage && file.size > MAX_IMAGE_BYTES) {
    return Response.json({ error: "Fotka je příliš velká (maximum je 60 MB)." }, { status: 413 });
  }
  if (videoExtension && file.size > MAX_VIDEO_BYTES) {
    return Response.json({ error: "Video je příliš velké (maximum je 200 MB)." }, { status: 413 });
  }

  // Ukázka na Vercelu nemá zapisovatelný disk: fotku zmenšíme a uložíme přímo do databáze jako data URL.
  if (process.env.DEMO_MODE === "true" || process.env.VERCEL) {
    if (!isImage) return Response.json({ error: "V ukázce lze nahrát jen fotku." }, { status: 400 });
    try {
      const raw = Buffer.from(await file.arrayBuffer());
      const input = file.type === "image/heic" || file.type === "image/heif"
        ? Buffer.from(await convertHeic({ buffer: raw, format: "JPEG", quality: 0.9 }))
        : raw;
      const small = await sharp(input).rotate().resize({ width: 960, height: 960, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 70, mozjpeg: true }).toBuffer();
      const demoKey = `data:image/jpeg;base64,${small.toString("base64")}`;
      const last = await db.exerciseMedia.findFirst({ where: { exerciseId: exercise.id, clientId: template.clientId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
      await db.exerciseMedia.create({ data: { exerciseId: exercise.id, clientId: template.clientId, kind: "IMAGE", storageKey: demoKey, sortOrder: (last?.sortOrder ?? -1) + 1 } });
      return Response.json({ ok: true });
    } catch (error) {
      console.error("demo media", error);
      return Response.json({ error: "Tento soubor se nepodařilo zpracovat. Zkuste jinou fotku." }, { status: 422 });
    }
  }

  const directory = path.join(process.cwd(), "public", "uploads", "exercises");
  await mkdir(directory, { recursive: true });
  const source = Buffer.from(await file.arrayBuffer());
  let kind: "IMAGE" | "VIDEO";
  let filename: string;

  try {
    if (isImage) {
      const input = file.type === "image/heic" || file.type === "image/heif"
        ? Buffer.from(await convertHeic({ buffer: source, format: "JPEG", quality: 0.9 }))
        : source;
      // Klientská aplikace už běžné fotky převádí na malý JPEG. Jejich
      // opětovné zpracování Sharpem na pomalejším VPS bylo hlavní prodleva.
      const optimized = file.type === "image/jpeg" && source.byteLength <= 1_200_000
        ? source
        : await sharp(input)
            .rotate()
            .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true, fastShrinkOnLoad: true })
            .jpeg({ quality: 72, mozjpeg: true })
            .toBuffer();
      kind = "IMAGE";
      filename = `${exercise.id}-${randomUUID()}.jpg`;
      await writeFile(path.join(directory, filename), optimized);
    } else {
      kind = "VIDEO";
      filename = `${exercise.id}-${randomUUID()}${videoExtension}`;
      await writeFile(path.join(directory, filename), source);
    }
  } catch (error) {
    console.error("exercise media conversion", error);
    return Response.json(
      { error: "Tento soubor se nepodařilo zpracovat. Zkuste ho vybrat z galerie znovu." },
      { status: 422 },
    );
  }

  const lastMedia = await db.exerciseMedia.findFirst({
    where: { exerciseId: exercise.id, clientId: template.clientId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true },
  });
  const storageKey = `/uploads/exercises/${filename}`;
  await db.exerciseMedia.create({
    data: { exerciseId: exercise.id, clientId: template.clientId, kind, storageKey, sortOrder: (lastMedia?.sortOrder ?? -1) + 1 },
  });

  return Response.json({ ok: true, storageKey });
}

/** Odstraní jednu konkrétní položku z galerie cviku. */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user?.trainerId) return Response.json({ error: "Nepřihlášený trenér." }, { status: 401 });

  const { id: exerciseId } = await context.params;
  const mediaId = new URL(request.url).searchParams.get("mediaId");
  const templateId = new URL(request.url).searchParams.get("templateId");
  if (!mediaId || !templateId) return Response.json({ error: "Chybí položka galerie nebo trénink." }, { status: 400 });
  const template = await db.workoutTemplate.findFirst({
    where: { id: templateId, trainerId: user.trainerId },
    select: { clientId: true },
  });
  if (!template?.clientId) return Response.json({ error: "Fotku nelze z tohoto tréninku smazat." }, { status: 400 });
  const media = await db.exerciseMedia.findFirst({
    where: { id: mediaId, exerciseId, clientId: template.clientId, exercise: { trainerId: user.trainerId } },
    select: { id: true, storageKey: true },
  });
  if (!media) return Response.json({ error: "Soubor nebyl nalezen." }, { status: 404 });

  await db.exerciseMedia.delete({ where: { id: media.id } });
  const prefix = "/uploads/exercises/";
  const remainingReferences = await db.exerciseMedia.count({ where: { OR: [{ storageKey: media.storageKey }, { posterKey: media.storageKey }] } });
  if (media.storageKey.startsWith(prefix) && remainingReferences === 0) {
    const filename = path.basename(media.storageKey);
    await rm(path.join(process.cwd(), "public", "uploads", "exercises", filename), { force: true }).catch(() => undefined);
    await rm(path.join(process.cwd(), "uploads", "exercises", filename), { force: true }).catch(() => undefined);
  }
  return Response.json({ ok: true });
}
