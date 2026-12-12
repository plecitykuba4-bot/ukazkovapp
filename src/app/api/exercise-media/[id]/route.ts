import { createReadStream, ReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { db } from "@/server/db";
import { getSessionUser } from "@/server/auth/session";

export const runtime = "nodejs";

const MIME_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif", ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".m4v": "video/x-m4v",
};

/** Funguje lokálně i na VPS a obslouží soubory z obou dřívějších složek. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response(null, { status: 401 });
  const { id } = await context.params;
  const media = await db.exerciseMedia.findUnique({
    where: { id },
    select: { storageKey: true, clientId: true, exercise: { select: { trainerId: true } } },
  });
  if (!media) return new Response(null, { status: 404 });

  const trainerCanRead = user.trainerId === media.exercise.trainerId;
  const directClientCanRead = Boolean(user.clientId && media.clientId && user.clientId === media.clientId);
  // Obecná externí technika (nikdy lokální upload bez vlastníka) je dostupná
  // klientům stejného trenéra. Lokální historické uploady tímto neprojdou.
  const genericMedia = media.clientId === null && !media.storageKey.startsWith("/uploads/");
  const clientBelongsToTrainer = user.clientId && genericMedia
    ? await db.client.findFirst({ where: { id: user.clientId, trainerId: media.exercise.trainerId }, select: { id: true } })
    : null;
  if (!trainerCanRead && !directClientCanRead && !clientBelongsToTrainer) return new Response(null, { status: 404 });

  const prefix = "/uploads/exercises/";
  if (!media.storageKey.startsWith(prefix)) return new Response(null, { status: 404 });
  const filename = path.basename(media.storageKey);
  if (filename !== media.storageKey.slice(prefix.length)) return new Response(null, { status: 400 });

  const extension = path.extname(filename).toLowerCase();
  const contentType = MIME_TYPES[extension] ?? "application/octet-stream";
  for (const directory of [path.join(process.cwd(), "public", "uploads", "exercises"), path.join(process.cwd(), "uploads", "exercises")]) {
    try {
      const filePath = path.join(/* turbopackIgnore: true */ directory, filename);
      const file = await stat(filePath);

      // Video prohlížeče vyžadují podporu Range, aby se dalo přehrávat a
      // přetáčet bez načtení celého souboru do paměti Node serveru.
      if (contentType.startsWith("video/")) {
        const range = request.headers.get("range");
        const commonHeaders = {
          "Content-Type": contentType,
          "Accept-Ranges": "bytes",
          "Cache-Control": "public, max-age=31536000, immutable",
        };
        if (range) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(range);
          if (!match) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.size}` } });
          const suffixLength = match[1] ? undefined : Number(match[2]);
          const start = match[1] ? Number(match[1]) : Math.max(0, file.size - suffixLength!);
          const end = match[2] && match[1] ? Math.min(Number(match[2]), file.size - 1) : file.size - 1;
          if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= file.size || end < start) {
            return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.size}` } });
          }
          const stream = Readable.toWeb(createReadStream(filePath, { start, end }) as ReadStream) as ReadableStream;
          return new Response(stream, {
            status: 206,
            headers: {
              ...commonHeaders,
              "Content-Length": String(end - start + 1),
              "Content-Range": `bytes ${start}-${end}/${file.size}`,
            },
          });
        }
        const stream = Readable.toWeb(createReadStream(filePath) as ReadStream) as ReadableStream;
        return new Response(stream, { headers: { ...commonHeaders, "Content-Length": String(file.size) } });
      }

      const body = await readFile(filePath);
      return new Response(body, { headers: { "Content-Type": contentType, "Cache-Control": "public, max-age=31536000, immutable" } });
    } catch { /* další složka může obsahovat soubor ze staršího nasazení */ }
  }
  return new Response(null, { status: 404 });
}
