import { requireCalendarClient } from "@/server/calendar/access";
import { db } from "@/server/db";
import { syncCalendar } from "@/server/calendar/service";
import { getClientCalendar } from "@/server/queries/calendar";
import { isYmd } from "@/lib/calendar/time";
import { EmptyState } from "@/components/shared/states";
import { ClientCalendar } from "./client-calendar";

export const metadata = { title: "Rezervace — Fitness trenér" };

export default async function ClientBookingPage({ searchParams }: { searchParams: Promise<{ den?: string }> }) {
  const session = await requireCalendarClient();
  const { den } = await searchParams;
  const client = await db.client.findUnique({ where: { id: session.clientId }, select: { trainerId: true, status: true } });
  if (!client || client.status === "ARCHIVED") {
    return <EmptyState title="Rezervace nejsou dostupné" description="Ozvi se prosím svému trenérovi." />;
  }
  await syncCalendar(client.trainerId);
  const data = await getClientCalendar(session.clientId, client.trainerId);
  const firstWithFree = data.days.find((d) => d.freeCount > 0 || d.slots.some((s) => s.state === "mine"))?.ymd ?? data.days[0]?.ymd;
  const selected = isYmd(den) && data.days.some((d) => d.ymd === den) ? den : firstWithFree;
  return <ClientCalendar data={data} selectedDay={selected} trainerLink={session.role === "ADMIN"} />;
}
