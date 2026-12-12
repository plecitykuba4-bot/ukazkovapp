import { db } from "@/server/db";
import { buildIcs } from "@/lib/calendar/ics";

/**
 * Odběr kalendáře v telefonu. Ověřuje se tajným odkazem (kalendářové
 * aplikace neposílají přihlašovací cookie). Trenér vidí své tréninky
 * se jmény klientů, klient jen své.
 */
export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!token || token.length < 20) return new Response("Nenalezeno", { status: 404 });
  const user = await db.user.findUnique({
    where: { calendarToken: token },
    select: { name: true, trainer: { select: { id: true } }, client: { select: { id: true } } },
  });
  if (!user) return new Response("Nenalezeno", { status: 404 });

  const since = new Date(Date.now() - 30 * 86_400_000);
  const where = user.trainer ? { trainerId: user.trainer.id } : user.client ? { clientId: user.client.id } : null;
  if (!where) return new Response("Nenalezeno", { status: 404 });

  const [bookings, blocks] = await Promise.all([
    db.booking.findMany({
      where: { ...where, startsAt: { gte: since }, status: { in: ["CONFIRMED", "PENDING", "CANCELLED"] } },
      include: { client: { select: { user: { select: { name: true } } } }, trainer: { select: { user: { select: { name: true } } } } },
      orderBy: { startsAt: "asc" },
      take: 1000,
    }),
    user.trainer ? db.calendarBlock.findMany({ where: { trainerId: user.trainer.id, endsAt: { gte: since } } }) : Promise.resolve([]),
  ]);

  const events = [
    ...bookings.map((b) => ({
      uid: `booking-${b.id}@fitness-trener`,
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      summary: user.trainer ? `Trénink: ${b.client.user.name}` : `Trénink – ${b.trainer.user.name}`,
      description: [b.status === "PENDING" ? "Čeká na potvrzení." : null, b.note].filter(Boolean).join("\n") || null,
      cancelled: b.status === "CANCELLED",
      updatedAt: b.updatedAt,
    })),
    ...blocks.map((b) => ({ uid: `block-${b.id}@fitness-trener`, startsAt: b.startsAt, endsAt: b.endsAt, summary: b.reason || "Zabráno" })),
  ];

  return new Response(buildIcs(user.trainer ? "Tréninky" : "Moje tréninky", events), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=300" },
  });
}
