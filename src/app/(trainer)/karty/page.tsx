import { requireTrainer } from "@/server/auth/guards";
import { db } from "@/server/db";
import { TrainingCardList } from "./card-list";
import { EmptyState } from "@/components/shared/states";

export const metadata = { title: "Tréninkové karty — Fitness trenér" };

export default async function TrainingCardsPage() {
  const trainer = await requireTrainer();
  const clients = await db.client.findMany({
    where: { trainerId: trainer.trainerId, status: "ACTIVE" },
    orderBy: { user: { name: "asc" } },
    include: { user: { select: { name: true, email: true } }, trainingPass: true },
  });

  return <div className="mx-auto w-full max-w-3xl">
    <h1 className="text-3xl font-bold tracking-tight">Tréninkové karty</h1>
    <p className="mb-5 mt-1 text-base text-muted-foreground">Vyber klienta, nastav počet zaplacených tréninků a ručně označ odcvičené.</p>
    {clients.length === 0 ? <EmptyState title="Zatím žádní klienti" description="Karty se zobrazí po přidání klientů." /> : <TrainingCardList clients={clients.map((client) => ({ id: client.id, name: client.user.name, email: client.user.email, total: client.trainingPass?.totalSessions ?? 0, used: client.trainingPass?.usedSessions ?? 0 }))} />}
  </div>;
}
