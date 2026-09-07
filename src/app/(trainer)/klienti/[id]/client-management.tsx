"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, EllipsisVertical, Pencil, Trash2 } from "lucide-react";
import {
  deleteClientPermanentlyAction,
  renameClientAction,
  setClientArchivedAction,
} from "@/server/actions/trainer";
import { Button } from "@/components/ui/button";

export function ClientManagement({
  clientId,
  clientName,
  archived,
}: {
  clientId: string;
  clientName: string;
  archived: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const rename = () => {
    setOpen(false);
    const name = prompt("Nové jméno klienta:", clientName)?.trim();
    if (!name || name === clientName) return;

    startTransition(async () => {
      const result = await renameClientAction(clientId, name);
      if (!result.ok) return alert(result.error);
      router.refresh();
    });
  };

  const changeArchiveState = () => {
    setOpen(false);
    const question = archived
      ? `Obnovit klienta ${clientName} mezi aktivní klienty?`
      : `Archivovat klienta ${clientName}? Jeho účet a všechna data zůstanou zachována.`;
    if (!confirm(question)) return;

    startTransition(async () => {
      const result = await setClientArchivedAction(clientId, !archived);
      if (!result.ok) return alert(result.error);
      router.refresh();
    });
  };

  const removePermanently = () => {
    setOpen(false);
    const confirmation = prompt(
      `Tímto NATRVALO smažete klienta ${clientName}, jeho účet, tréninky, výsledky a historii. Pro potvrzení napište SMAZAT.`,
    );
    if (confirmation !== "SMAZAT") return;

    startTransition(async () => {
      const result = await deleteClientPermanentlyAction(clientId);
      if (!result.ok) return alert(result.error);
      router.replace("/klienti");
      router.refresh();
    });
  };

  return (
    <div className="relative shrink-0">
      <Button
        type="button"
        variant="secondary"
        disabled={pending}
        onClick={() => setOpen((value) => !value)}
        aria-label={`Možnosti klienta ${clientName}`}
        aria-expanded={open}
        className="px-3"
      >
        <EllipsisVertical aria-hidden="true" />
        <span className="sr-only">Možnosti</span>
      </Button>

      {open && (
        <div className="absolute right-0 top-full z-30 mt-2 w-64 overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface p-2 shadow-xl">
          <button type="button" onClick={rename} className="flex min-h-touch w-full items-center gap-3 rounded-[var(--radius-button)] px-3 text-left font-semibold hover:bg-surface-muted">
            <Pencil aria-hidden="true" className="size-5" />
            Přejmenovat klienta
          </button>
          <button type="button" onClick={changeArchiveState} className="flex min-h-touch w-full items-center gap-3 rounded-[var(--radius-button)] px-3 text-left font-semibold hover:bg-surface-muted">
            {archived ? <ArchiveRestore aria-hidden="true" className="size-5" /> : <Archive aria-hidden="true" className="size-5" />}
            {archived ? "Obnovit klienta" : "Archivovat klienta"}
          </button>
          <button type="button" onClick={removePermanently} className="flex min-h-touch w-full items-center gap-3 rounded-[var(--radius-button)] px-3 text-left font-semibold text-danger hover:bg-danger/10">
            <Trash2 aria-hidden="true" className="size-5" />
            Smazat natrvalo
          </button>
        </div>
      )}
    </div>
  );
}
