"use client";

import { useRef, useState } from "react";
import { ImagePlus, LoaderCircle, Trash2, Video, X, ZoomIn } from "lucide-react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";

type Media = { id: string; kind: string; storageKey: string };

function mediaSrc(media: Media) {
  return media.storageKey.startsWith("/uploads/")
    ? `/api/exercise-media/${media.id}`
    : media.storageKey;
}

export function ExerciseImageUpload({ exerciseId, templateId, workoutId, media }: { exerciseId: string; templateId?: string; workoutId?: string; media: Media[] }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [selectedMedia, setSelectedMedia] = useState<Media | null>(null);

  const prepareImage = async (file: File): Promise<File> => {
    if (!file.type.match(/^image\/(jpeg|png|webp)$/)) return file;
    try {
      const bitmap = await createImageBitmap(file);
      const longestSide = Math.max(bitmap.width, bitmap.height);
      if (longestSide <= 1280 && file.size <= 1.2 * 1024 * 1024) {
        bitmap.close();
        return file;
      }
      // Fotka se zmenší přímo v telefonu. Přes síť pak nejde několik MB a
      // server ji nemusí znovu náročně převádět.
      const scale = Math.min(1, 1280 / longestSide);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) { bitmap.close(); return file; }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.72));
      if (!blob || blob.size >= file.size) return file;
      return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "fotka"}.jpg`, { type: "image/jpeg" });
    } catch { return file; }
  };

  const sendUpload = (file: File) => new Promise<{ ok: boolean; status: number; error?: string }>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", `/api/exercises/${exerciseId}/image`);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) setMessage(`Nahrávám fotku… ${Math.round((event.loaded / event.total) * 100)} %`);
    };
    request.onerror = () => reject(new Error("network"));
    request.onload = () => {
      let result: { error?: string } = {};
      try { result = JSON.parse(request.responseText) as { error?: string }; } catch { /* empty response */ }
      resolve({ ok: request.status >= 200 && request.status < 300, status: request.status, error: result.error });
    };
    const data = new FormData();
    data.set("image", file);
    if (templateId) data.set("templateId", templateId);
    if (workoutId) data.set("workoutId", workoutId);
    request.send(data);
  });

  const upload = async (file?: File) => {
    if (!file) return;
    const isVideo = file.type.startsWith("video/");
    const maxBytes = isVideo ? 200 * 1024 * 1024 : 60 * 1024 * 1024;
    if (file.size > maxBytes) {
      setMessage(isVideo ? "Video je příliš velké (maximum 200 MB)." : "Fotka je příliš velká (maximum 60 MB).");
      return;
    }
    setUploading(true);
    setMessage(isVideo ? "Nahrávám video…" : "Připravuji menší fotku pro rychlé nahrání…");
    try {
      const uploadFile = isVideo ? file : await prepareImage(file);
      const result = await sendUpload(uploadFile);
      if (!result.ok) {
        setMessage(result.status === 413 ? "Soubor je příliš velký. Fotka může mít 60 MB, video 200 MB." : result.error ?? "Fotku se nepodařilo nahrát.");
        return;
      }
      setMessage(workoutId ? "Soubor je uložený a uvidí ho i trenér." : "Soubor je uložený a uvidí ho i klient.");
      router.refresh();
    } catch {
      setMessage("Nahrávání se přerušilo. Zkontrolujte připojení a zkuste to znovu.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const remove = async (item: Media) => {
    if (!templateId || !confirm("Opravdu smazat tento soubor z galerie?")) return;
    setDeletingId(item.id);
    setMessage(null);
    try {
      const response = await fetch(`/api/exercises/${exerciseId}/image?mediaId=${encodeURIComponent(item.id)}&templateId=${encodeURIComponent(templateId)}`, { method: "DELETE" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) setMessage(result.error ?? "Soubor se nepodařilo smazat.");
      else router.refresh();
    } catch {
      setMessage("Soubor se nepodařilo smazat. Zkuste to znovu.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="-ml-6 mt-2 w-[calc(100%+1.5rem)] rounded-[var(--radius-button)] border border-border bg-surface p-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0"><p className="text-sm font-semibold">Fotky a videa</p><p className="text-xs text-muted-foreground">{media.length === 0 ? "Galerie telefonu" : `${media.length} souborů v galerii`}</p></div>
        <button type="button" disabled={uploading} onClick={() => inputRef.current?.click()} className="flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-button)] bg-primary px-3 text-sm font-bold text-primary-foreground disabled:opacity-60">
          {uploading ? <LoaderCircle className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}{media.length ? "Přidat další" : "Přidat"}
        </button>
        <input ref={inputRef} type="file" accept="image/*,video/mp4,video/quicktime,video/webm,video/x-m4v" className="sr-only" onChange={(event) => upload(event.target.files?.[0])} />
      </div>
      {media.length > 0 && <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
        {media.map((item, index) => <li key={item.id} className="relative aspect-square overflow-hidden rounded-lg border border-border bg-surface-muted">
          {item.kind === "IMAGE" ? (
            <button type="button" onClick={() => setSelectedMedia(item)} className="group size-full" aria-label={`Otevřít fotku techniky cviku ${index + 1} přes celou obrazovku`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={mediaSrc(item)} alt={`Technika cviku ${index + 1}`} className="size-full object-cover" />
              <span className="absolute inset-0 flex items-center justify-center bg-black/0 text-white opacity-0 transition group-hover:bg-black/35 group-hover:opacity-100"><ZoomIn aria-hidden="true" className="size-6" /></span>
            </button>
          ) : (
            <button type="button" onClick={() => setSelectedMedia(item)} className="group flex size-full flex-col items-center justify-center gap-1 text-muted-foreground" aria-label={`Přehrát video techniky cviku ${index + 1}`}>
              <Video className="size-6 transition-transform group-hover:scale-110" />
              <span className="text-xs font-semibold">Přehrát video</span>
            </button>
          )}
          {!workoutId && <button type="button" onClick={() => remove(item)} disabled={deletingId !== null} aria-label={`Smazat soubor ${index + 1}`} className="absolute right-1 top-1 flex size-7 items-center justify-center rounded-full bg-background/95 text-danger shadow-sm disabled:opacity-60">
            {deletingId === item.id ? <LoaderCircle className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
          </button>}
        </li>)}
      </ul>}
      {message && <p role="status" className="mt-2 text-sm font-medium text-muted-foreground">{message}</p>}
      {selectedMedia && typeof document !== "undefined" && createPortal(
        <div role="dialog" aria-modal="true" aria-label={selectedMedia.kind === "VIDEO" ? "Přehrávač videa cviku" : "Náhled fotky cviku"} className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={() => setSelectedMedia(null)}>
          <div className="relative flex max-h-full w-full max-w-4xl flex-col items-end gap-3" onClick={(event) => event.stopPropagation()}>
            <button type="button" onClick={() => setSelectedMedia(null)} className="flex min-h-touch items-center gap-2 rounded-[var(--radius-button)] bg-surface px-4 font-bold text-foreground"><X aria-hidden="true" className="size-5" />Zavřít náhled</button>
            {selectedMedia.kind === "VIDEO" ? (
              <video controls autoPlay playsInline className="max-h-[calc(100dvh-7rem)] w-full rounded-xl bg-black" src={mediaSrc(selectedMedia)}>
                Váš prohlížeč nepodporuje přehrání tohoto videa.
              </video>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={mediaSrc(selectedMedia)} alt="Zvětšená fotka techniky cviku" className="max-h-[calc(100dvh-7rem)] w-auto max-w-full rounded-xl object-contain" />
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
