import { db } from "@/server/db";
import { getSessionUser } from "@/server/auth/session";
import { buildIcs } from "@/lib/calendar/ics";

/** Jeden termín jako soubor .ics — „Přidat do kalendáře v telefonu“. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response("Přihlaste se.", { status: 401 });
  const { id } = await context.params;
  const owner = user.trainerId ? { trainerId: user.trainerId } : user.clientId ? { clientId: user.clientId } : null;
  if (!owner) return new Response("Nenalezeno", { status: 404 });
  const booking = await db.booking.findFirst({
    where: { id, ...owner },
    include: { client: { select: { user: { select: { name: true } } } }, trainer: { select: { user: { select: { name: true } } } } },
  });
  if (!booking) return new Response("Nenalezeno", { status: 404 });
  const ics = buildIcs("Trénink", [
    {
      uid: `booking-${booking.id}@fitness-trener`,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
      summary: user.trainerId ? `Trénink: ${booking.client.user.name}` : `Trénink – ${booking.trainer.user.name}`,
      description: booking.note,
      cancelled: booking.status === "CANCELLED",
    },
  ]);
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="trenink.ics"',
    },
  });
}
