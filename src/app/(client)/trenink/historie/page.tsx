import Link from "@/components/ui/app-link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireClient } from "@/server/auth/guards";
import { getWorkoutHistory } from "@/server/queries/client";
import { EmptyState } from "@/components/shared/states";
import { formatDate } from "@/lib/format";

export const metadata = { title: "Historie tréninků — Fitness trenér" };

export default async function WorkoutHistoryListPage() {
  const client = await requireClient();
  const history = await getWorkoutHistory(client.clientId, 200);

  return (
    <div className="mx-auto w-full max-w-xl">
      <Link href="/trenink" className="mb-4 inline-flex min-h-touch items-center gap-1 text-base font-semibold text-primary-strong">
        <ChevronLeft aria-hidden="true" className="size-5" />
        Zpět
      </Link>
      <h1 className="mb-5 text-3xl font-bold tracking-tight">Historie tréninků</h1>

      {history.length === 0 ? (
        <EmptyState title="Zatím žádné odcvičené tréninky" description="Jakmile dokončíte trénink, objeví se tady." />
      ) : (
        <ul className="flex flex-col gap-2">
          {history.map((w) => (
            <li key={w.id}>
              <Link
                href={`/trenink/${w.id}/souhrn`}
                className="flex min-h-touch items-center justify-between gap-3 rounded-[var(--radius-button)] border border-primary/20 bg-surface-muted px-4 transition-colors hover:bg-primary/10"
              >
                <span>
                  <span className="block font-semibold">{w.name}</span>
                  <span className="text-sm text-muted-foreground">{formatDate(w.startedAt)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-primary-strong">
                  Cviky a váhy
                  <ChevronRight aria-hidden="true" className="size-4" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
