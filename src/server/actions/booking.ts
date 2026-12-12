"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { requireCalendarClient } from "@/server/calendar/access";
import { getRules, loadConflicts, lockTrainerCalendar, notify, notifyWaitlist, deductPass } from "@/server/calendar/service";
import { checkClientBooking, isLateCancel, rangesForWeekday } from "@/lib/calendar/slots";
import { bookingLabel, everyWeekdayLabel, isYmd, minutesLabel, pragueParts, pragueToUtc, weekdayOf } from "@/lib/calendar/time";

export type BookingResult = { ok: true; message: string } | { ok: false; error: string };

const GENERIC_ERROR = "Něco se nepovedlo. Zkus to prosím znovu.";

function refresh() {
  for (const path of ["/terminy", "/dnes", "/karta", "/kalendar", "/prehled", "/karty"]) revalidatePath(path);
}

async function clientContext() {
  const session = await requireCalendarClient();
  const client = await db.client.findUnique({
    where: { id: session.clientId },
    select: { id: true, status: true, trainerId: true, trainer: { select: { userId: true } } },
  });
  if (!client || client.status === "ARCHIVED") return null;
  return { session, client };
}

const SlotSchema = z.object({
  ymd: z.string().refine(isYmd),
  startMinute: z.number().int().min(0).max(24 * 60),
  weekly: z.boolean(),
});

/** Klient se sám zapíše na volnou hodinu. */
export async function bookSlotAction(values: z.infer<typeof SlotSchema>): Promise<BookingResult> {
  const parsed = SlotSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: "Vyber termín." };
  const context = await clientContext();
  if (!context) return { ok: false, error: "Rezervace teď nejsou dostupné." };
  const { session, client } = context;
  const { ymd, startMinute, weekly } = parsed.data;

  try {
    const result = await db.$transaction(async (tx): Promise<BookingResult> => {
      // Zámek zajistí, že stejnou poslední volnou hodinu nezaberou dva klienti naráz.
      await lockTrainerCalendar(tx, client.trainerId);
      const rules = await getRules(tx, client.trainerId);
      const ranges = rangesForWeekday(await tx.availabilityRange.findMany({ where: { trainerId: client.trainerId } }), weekdayOf(ymd));
      const startsAt = pragueToUtc(ymd, startMinute);
      const endsAt = pragueToUtc(ymd, startMinute + rules.slotMinutes);
      const conflicts = await loadConflicts(tx, client.trainerId, startsAt, endsAt);
      const check = checkClientBooking({ ymd, startMinute, rules, ranges, ...conflicts, clientId: client.id, now: new Date() });
      if (!check.ok) return { ok: false, error: check.reason };

      const status = rules.requireApproval ? "PENDING" : "CONFIRMED";
      await tx.booking.create({
        data: { trainerId: client.trainerId, clientId: client.id, startsAt, endsAt, status, createdBy: "CLIENT" },
      });
      await tx.waitlistEntry.deleteMany({ where: { clientId: client.id, startsAt } });

      if (weekly) {
        const existing = await tx.bookingSeries.findFirst({
          where: { clientId: client.id, weekday: weekdayOf(ymd), startMinute, status: { in: ["ACTIVE", "REQUESTED"] } },
        });
        if (!existing) {
          // První výskyt je už zapsaný výše; řada začíná o týden později.
          const next = new Date(startsAt.getTime() + 7 * 86_400_000);
          await tx.bookingSeries.create({
            data: {
              trainerId: client.trainerId,
              clientId: client.id,
              weekday: weekdayOf(ymd),
              startMinute,
              durationMin: rules.slotMinutes,
              intervalWeeks: 1,
              startDate: pragueParts(next).ymd,
              status: "REQUESTED",
            },
          });
        }
      }

      const when = bookingLabel(startsAt);
      const extra = weekly ? ` Chce tenhle čas pravidelně (${everyWeekdayLabel(weekdayOf(ymd))} ${minutesLabel(startMinute)}).` : "";
      await notify(
        tx,
        client.trainer.userId,
        rules.requireApproval || weekly ? "BOOKING_REQUEST" : "BOOKING_NEW",
        rules.requireApproval ? "Žádost o trénink" : "Nová rezervace",
        `${session.name}: ${when}.${extra}`,
        `/kalendar?den=${ymd}`,
      );
      if (rules.requireApproval) return { ok: true, message: "Žádost odeslána. Trenér ji potvrdí." };
      return { ok: true, message: weekly ? "Zapsáno. O pravidelný termín jsi požádal trenéra." : "Zapsáno. Hodina je tvoje." };
    });
    if (result.ok) refresh();
    return result;
  } catch (error) {
    console.error("bookSlotAction", error);
    return { ok: false, error: GENERIC_ERROR };
  }
}

/** Klient zruší svůj termín. Po lhůtě se vstup strhne. */
export async function cancelMyBookingAction(bookingId: string): Promise<BookingResult> {
  const context = await clientContext();
  if (!context) return { ok: false, error: GENERIC_ERROR };
  const { session, client } = context;
  try {
    const booking = await db.booking.findFirst({ where: { id: bookingId, clientId: client.id, status: { in: ["PENDING", "CONFIRMED"] } } });
    if (!booking) return { ok: false, error: "Termín už není aktivní." };
    if (booking.startsAt.getTime() <= Date.now()) return { ok: false, error: "Trénink už začal." };
    const rules = await getRules(db, client.trainerId);
    const late = booking.status === "CONFIRMED" && isLateCancel(booking.startsAt, rules.cancelHours, new Date());
    await db.$transaction(async (tx) => {
      await tx.booking.update({
        where: { id: booking.id },
        data: { status: "CANCELLED", cancelledAt: new Date(), cancelledBy: "CLIENT", attendance: late ? "LATE_CANCEL" : null },
      });
      if (late && rules.autoDeductPass) await deductPass(tx, booking.id);
      await notifyWaitlist(tx, client.trainerId, booking.startsAt, booking.endsAt);
      await notify(tx, client.trainer.userId, "BOOKING_CANCELLED", "Klient zrušil trénink", `${session.name}: ${bookingLabel(booking.startsAt)}${late ? " (pozdě, vstup se strhl)" : ""}.`, "/kalendar");
    });
    refresh();
    return { ok: true, message: late && rules.autoDeductPass ? "Zrušeno. Bylo to po lhůtě, vstup se strhl." : "Zrušeno." };
  } catch (error) {
    console.error("cancelMyBookingAction", error);
    return { ok: false, error: GENERIC_ERROR };
  }
}

/** Zapíše / odepíše klienta z čekací listiny plné hodiny. */
export async function toggleWaitlistAction(ymd: string, startMinute: number): Promise<BookingResult> {
  if (!isYmd(ymd) || !Number.isInteger(startMinute)) return { ok: false, error: GENERIC_ERROR };
  const context = await clientContext();
  if (!context) return { ok: false, error: GENERIC_ERROR };
  const { client } = context;
  const startsAt = pragueToUtc(ymd, startMinute);
  if (startsAt.getTime() <= Date.now()) return { ok: false, error: "Tenhle čas už proběhl." };
  try {
    const existing = await db.waitlistEntry.findUnique({ where: { clientId_startsAt: { clientId: client.id, startsAt } } });
    if (existing) {
      await db.waitlistEntry.delete({ where: { id: existing.id } });
      refresh();
      return { ok: true, message: "Už nečekáš na tenhle termín." };
    }
    await db.waitlistEntry.create({ data: { trainerId: client.trainerId, clientId: client.id, startsAt } });
    refresh();
    return { ok: true, message: "Dáme ti vědět, když se uvolní." };
  } catch (error) {
    console.error("toggleWaitlistAction", error);
    return { ok: false, error: GENERIC_ERROR };
  }
}

/** Klient ukončí svůj pravidelný termín (budoucí výskyty se zruší). */
export async function endMySeriesAction(seriesId: string): Promise<BookingResult> {
  const context = await clientContext();
  if (!context) return { ok: false, error: GENERIC_ERROR };
  const { session, client } = context;
  try {
    const series = await db.bookingSeries.findFirst({ where: { id: seriesId, clientId: client.id, status: { in: ["ACTIVE", "REQUESTED"] } } });
    if (!series) return { ok: false, error: "Pravidelný termín nebyl nalezen." };
    const rules = await getRules(db, client.trainerId);
    const now = new Date();
    await db.$transaction(async (tx) => {
      await tx.bookingSeries.update({ where: { id: series.id }, data: { status: "ENDED" } });
      // Termíny ve lhůtě pro zrušení zdarma ruší; ty těsně před začátkem nechává.
      const future = await tx.booking.findMany({ where: { seriesId: series.id, status: { in: ["PENDING", "CONFIRMED"] }, startsAt: { gt: now } } });
      for (const booking of future) {
        if (isLateCancel(booking.startsAt, rules.cancelHours, now)) continue;
        await tx.booking.update({ where: { id: booking.id }, data: { status: "CANCELLED", cancelledAt: now, cancelledBy: "CLIENT" } });
        await notifyWaitlist(tx, client.trainerId, booking.startsAt, booking.endsAt);
      }
      await notify(tx, client.trainer.userId, "BOOKING_CANCELLED", "Konec pravidelného termínu", `${session.name} už nechce ${everyWeekdayLabel(series.weekday, series.intervalWeeks)} ${minutesLabel(series.startMinute)}.`, "/kalendar");
    });
    refresh();
    return { ok: true, message: "Pravidelný termín je ukončený." };
  } catch (error) {
    console.error("endMySeriesAction", error);
    return { ok: false, error: GENERIC_ERROR };
  }
}

/** Soukromý odkaz klienta pro odběr vlastních tréninků v telefonu. */
export async function myCalendarTokenAction(renew: boolean): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const session = await requireCalendarClient();
  try {
    const user = await db.user.findUnique({ where: { id: session.id }, select: { calendarToken: true } });
    if (user?.calendarToken && !renew) return { ok: true, token: user.calendarToken };
    const { randomBytes } = await import("node:crypto");
    const token = randomBytes(24).toString("base64url");
    await db.user.update({ where: { id: session.id }, data: { calendarToken: token } });
    return { ok: true, token };
  } catch (error) {
    console.error("myCalendarTokenAction", error);
    return { ok: false, error: GENERIC_ERROR };
  }
}
