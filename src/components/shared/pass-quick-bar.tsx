"use client";

import { useState, useTransition } from "react";
import { Check, CreditCard, Undo2 } from "lucide-react";
import Link from "@/components/ui/app-link";
import { setTrainingPassUsageAction } from "@/server/actions/trainer";
import { cn } from "@/lib/utils";

/**
 * Pruh „Kartička“ přilepený nahoře u klienta a jeho tréninku. Trenér
 * zapomínal odklikávat vstupy na kartách — tady to má pořád na očích
 * a zapíše vstup jedním klepnutím, aniž by odcházel na Karty.
 */
export function PassQuickBar({
  clientId,
  total,
  used,
  usedToday,
}: {
  clientId: string;
  total: number;
  used: number;
  /** Poslední vstup je z dneška — chrání před dvojím zápisem. */
  usedToday: boolean;
}) {
  const [pending, startTransition] = useTransition();
  // Okamžitá odezva: číslo se změní hned, server dorovná na pozadí.
  const [optimistic, setOptimistic] = useState<{ used: number; today: boolean } | null>(null);
  const currentUsed = optimistic?.used ?? used;
  const today = optimistic?.today ?? usedToday;
  const left = Math.max(total - currentUsed, 0);

  const write = () => {
    if (pending || currentUsed >= total) return;
    setOptimistic({ used: currentUsed + 1, today: true });
    startTransition(async () => {
      await setTrainingPassUsageAction(clientId, currentUsed);
    });
  };

  const undo = () => {
    if (pending || currentUsed === 0) return;
    setOptimistic({ used: currentUsed - 1, today: false });
    startTransition(async () => {
      // Klepnutí na poslední zaškrtnuté kolečko ho zruší.
      await setTrainingPassUsageAction(clientId, currentUsed - 1);
    });
  };

  const base =
    "sticky top-[var(--app-top-offset)] z-30 -mx-3 mb-4 flex min-h-[3.5rem] items-center gap-3 border-b px-4 py-2 shadow-sm backdrop-blur-xl md:-mx-4";

  if (total === 0 || currentUsed >= total) {
    return (
      <Link
        href={`/karty/${clientId}`}
        className={cn(base, "border-warning/50 bg-background/95 text-foreground")}
      >
        <CreditCard aria-hidden="true" className="size-6 shrink-0" />
        <span className="flex-1 text-lg font-bold">
          Kartička {total === 0 ? "není založená" : "je vyčerpaná"}
        </span>
        <span className="text-sm font-bold underline">Obnovit</span>
      </Link>
    );
  }

  if (today) {
    return (
      <div className={cn(base, "border-success/40 bg-background/95")}>
        <Check aria-hidden="true" className="size-6 shrink-0 text-success" />
        <span className="flex-1 text-lg font-bold">
          Kartička: dnes zapsáno
          <span className="ml-2 text-base font-semibold text-muted-foreground tabular">zbývá {left}</span>
        </span>
        <button
          type="button"
          onClick={undo}
          disabled={pending}
          className="flex min-h-touch items-center gap-1 rounded-[var(--radius-button)] px-3 text-sm font-bold text-muted-foreground hover:bg-surface-muted disabled:opacity-50"
        >
          <Undo2 aria-hidden="true" className="size-4" />
          Vrátit
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={write}
      disabled={pending}
      className={cn(base, "w-[calc(100%+1.5rem)] border-blue-700 bg-blue-700 text-left text-white active:brightness-95 disabled:opacity-70 md:w-[calc(100%+2rem)]")}
    >
      <CreditCard aria-hidden="true" className="size-6 shrink-0" />
      <span className="flex-1 text-lg font-bold">
        Kartička: zapsat vstup
      </span>
      <span className="tabular text-base font-bold">
        {currentUsed + 1}/{total}
      </span>
    </button>
  );
}
