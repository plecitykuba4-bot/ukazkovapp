import Link from "@/components/ui/app-link";
import { ArrowLeft } from "lucide-react";
import { requireOwnedClient } from "@/server/auth/guards";
import { db } from "@/server/db";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TrainingPassCard } from "@/components/shared/training-pass-card";
import { updateTrainingPassAction } from "@/server/actions/trainer";
import { formatDateInput } from "@/lib/format";

export const metadata = { title: "Karta klienta — Fitness trenér" };

export default async function TrainingCardDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { client } = await requireOwnedClient(id);
  const pass = await db.trainingPass.findUnique({
    where: { clientId: client.id },
    include: { usage: { orderBy: { slot: "asc" } } },
  });
  const total = pass?.totalSessions ?? 0;
  const used = pass?.usedSessions ?? 0;
  const purchasedAt = pass?.purchasedAt ?? pass?.createdAt;
  return <div className="mx-auto w-full max-w-xl">
    <Button asChild variant="ghost" className="mb-3"><Link href="/karty"><ArrowLeft aria-hidden="true" />Zpět na karty</Link></Button>
    <TrainingPassCard name={client.user.name} total={total} used={used} purchasedAt={purchasedAt} usageDates={pass?.usage.map((entry) => entry.usedAt)} editable clientId={client.id} />
    <Card className="mt-5">
      <CardHeader><CardTitle>Nastavení karty</CardTitle></CardHeader>
      <CardContent>
        <form key={pass?.updatedAt.toISOString() ?? "new"} action={updateTrainingPassAction} className="grid gap-4 sm:grid-cols-2 sm:items-end">
          <input type="hidden" name="clientId" value={client.id} />
          <label className="text-base font-semibold">Počet zaplacených tréninků<input className="mt-1 min-h-touch w-full rounded-[var(--radius-button)] border-2 bg-surface px-3" name="totalSessions" type="number" min="0" max="50" defaultValue={total} required /></label>
          <label className="text-base font-semibold">Datum zakoupení<input className="mt-1 min-h-touch w-full rounded-[var(--radius-button)] border-2 bg-surface px-3" name="purchasedAt" type="date" defaultValue={purchasedAt ? formatDateInput(purchasedAt) : ""} /></label>
          <Button type="submit" className="sm:col-span-2">Uložit</Button>
        </form>
      </CardContent>
    </Card>
  </div>;
}
