"use client";

import { useState, useTransition } from "react";
import { Check, Flame, Pencil, Plus, Trash2, X } from "lucide-react";
import { updateTemplateWarmupAction } from "@/server/actions/template";
import { Button } from "@/components/ui/button";

/** Volitelná úvodní část plánu, kterou klient v tréninku jednoduše odškrtne. */
export function WarmupEditor({
  templateId,
  initialInstructions,
}: {
  templateId: string;
  initialInstructions: string | null;
}) {
  const [editing, setEditing] = useState(initialInstructions === null);
  const [instructions, setInstructions] = useState(initialInstructions ?? "");
  const [savedInstructions, setSavedInstructions] = useState(initialInstructions);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const save = () => {
    const next = instructions.trim();
    if (!next) {
      setError("Napište prosím, co má klient na rozcvičku udělat.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await updateTemplateWarmupAction(templateId, next);
      if (result.ok) {
        setSavedInstructions(next);
        setEditing(false);
      } else {
        setError(result.error);
      }
    });
  };

  const remove = () => {
    if (!confirm("Opravdu odstranit rozcvičku z tohoto plánu?")) return;
    setError(null);
    startTransition(async () => {
      const result = await updateTemplateWarmupAction(templateId, null);
      if (result.ok) {
        setSavedInstructions(null);
        setInstructions("");
        setEditing(false);
      } else {
        setError(result.error);
      }
    });
  };

  if (!savedInstructions && !editing) {
    return (
      <Button type="button" variant="secondary" block onClick={() => setEditing(true)}>
        <Plus aria-hidden="true" />
        Přidat rozcvičku
      </Button>
    );
  }

  return (
    <section className="rounded-[var(--radius-button)] border-2 border-primary/25 bg-primary/[0.06] p-4">
      <h2 className="flex items-center gap-2 text-xl font-bold">
        <Flame aria-hidden="true" className="size-5 text-primary-strong" />
        Rozcvička
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Zobrazí se klientovi úplně na začátku tréninku jako jednoduchý krok k odškrtnutí.
      </p>

      {editing ? (
        <>
          <label className="mt-4 block">
            <span className="mb-1 block text-base font-semibold">Co má klient udělat</span>
            <textarea
              value={instructions}
              onChange={(event) => setInstructions(event.target.value)}
              maxLength={1500}
              rows={4}
              placeholder="Např. 5 minut chůze na pásu, mobilita ramen a 2 lehké zahřívací série."
              className="w-full rounded-[var(--radius-button)] border-2 border-border bg-surface px-4 py-3 text-base text-foreground focus:border-primary focus:outline-none"
            />
          </label>
          {error && <p role="alert" className="mt-2 text-sm font-semibold text-danger">{error}</p>}
          <div className="mt-3 flex gap-2">
            <Button type="button" onClick={save} disabled={pending}>
              <Check aria-hidden="true" />
              {pending ? "Ukládám…" : "Uložit rozcvičku"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => {
                setInstructions(savedInstructions ?? "");
                setError(null);
                setEditing(false);
              }}
            >
              <X aria-hidden="true" />
              Zrušit
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-3 whitespace-pre-wrap rounded-[var(--radius-button)] bg-surface p-3 text-base">
            {savedInstructions}
          </p>
          <div className="mt-3 flex gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditing(true)} disabled={pending}>
              <Pencil aria-hidden="true" />
              Upravit
            </Button>
            <Button type="button" variant="danger" onClick={remove} disabled={pending}>
              <Trash2 aria-hidden="true" />
              Odstranit
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
