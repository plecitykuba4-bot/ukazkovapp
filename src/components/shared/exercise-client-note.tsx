"use client";

import { useEffect, useState } from "react";

export function ExerciseClientNote({ exerciseId }: { exerciseId: string }) {
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [notes, setNotes] = useState<{ id: string; body: string }[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/workout-exercises/${exerciseId}/notes`, { signal: controller.signal })
      .then(async (response) => { if (response.ok) setNotes(await response.json()); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [exerciseId]);
  return <form className="mt-3 space-y-2" onSubmit={async (event) => {
    event.preventDefault();
    setPending(true);
    setMessage("");
    try {
      const response = await fetch(`/api/workout-exercises/${exerciseId}/notes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) });
      const result = await response.json();
      if (!response.ok) setMessage(result.error ?? "Poznámku se nepodařilo uložit.");
      else { setNotes((previous) => [...previous, { id: crypto.randomUUID(), body: result.body }]); setBody(""); setMessage("Poznámka je uložená a uvidí ji trenér."); }
    } catch { setMessage("Zkontrolujte připojení a zkuste to znovu."); }
    finally { setPending(false); }
  }}>
    {notes.map((note) => <p key={note.id} className="whitespace-pre-wrap rounded-lg bg-surface-muted p-3 text-sm">{note.body}</p>)}
    <label className="block text-sm font-semibold">Moje poznámka ke cviku
      <textarea value={body} onChange={(event) => setBody(event.target.value)} required maxLength={2000} rows={3} placeholder="Jak se vám cvičilo? Co potřebujete probrat s trenérem?" className="mt-1 w-full rounded-lg border border-border bg-surface p-3 text-base" />
    </label>
    <button disabled={pending} className="rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-60">{pending ? "Ukládám…" : "Přidat poznámku"}</button>
    {message && <p role="status" className="text-sm">{message}</p>}
  </form>;
}
