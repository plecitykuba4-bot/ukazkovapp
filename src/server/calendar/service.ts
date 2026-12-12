import "server-only";

import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { calendarEnabledFor } from "@/server/calendar/access";
import { seriesDates } from "@/lib/calendar/recurrence";
import { DEFAULT_RULES, overlaps, type ScheduleRules } from "@/lib/calendar/slots";
import { addDays, bookingLabel, pragueParts, pragueToUtc, timeLabel, todayYmd } from "@/lib/calendar/time";
import type { NotificationType } from "@/lib/enums";

type Tx = Prisma.TransactionClient;

/** Pravidelné termíny se ukládají jako jednotlivé rezervace tolik dní dopředu. */
export const SERIES_HORIZON_DAYS = 84;

export async function getRules(client: Tx | typeof db, trainerId: string): Promise<ScheduleRules & { autoDeductPass: boolean }> {
  const schedule = await client.trainerSchedule.findUnique({ where: { trainerId } });
  return {
    slotMinutes: schedule?.slotMinutes ?? DEFAULT_RULES.slotMinutes,
    capacity: schedule?.capacity ?? DEFAULT_RULES.capacity,
    bookingLeadHours: schedule?.bookingLeadHours ?? DEFAULT_RULES.bookingLeadHours,
    bookingHorizonDays: schedule?.bookingHorizonDays ?? DEFAULT_RULES.bookingHorizonDays,
    cancelHours: schedule?.cancelHours ?? DEFAULT_RULES.cancelHours,
    requireApproval: schedule?.requireApproval ?? DEFAULT_RULES.requireApproval,
    autoDeductPass: schedule?.autoDeductPass ?? true,
  };
}

/**
 * Zámek na kalendář trenéra po dobu transakce. Zápis do řádku drží zámek
 * až do commitu (PostgreSQL i SQLite), takže dvě souběžné rezervace stejné
 * hodiny se seřadí za sebe a druhá už uvidí, že je plno.
 */
export async function lockTrainerCalendar(tx: Tx, trainerId: string) {
  await tx.trainerSchedule.upsert({
    where: { trainerId },
    create: { trainerId },
    update: { lockVersion: { increment: 1 } },
  });
}

/** Rezervace a blokace, které zasahují do daného úseku. */
export async function loadConflicts(tx: Tx, trainerId: string, startsAt: Date, endsAt: Date) {
  const [bookings, blocks] = await Promise.all([
    tx.booking.findMany({
      where: { trainerId, status: { in: ["PENDING", "CONFIRMED"] }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      select: { id: true, clientId: true, startsAt: true, endsAt: true, status: true, seriesId: true },
    }),
    tx.calendarBlock.findMany({
      where: { trainerId, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      select: { id: true, startsAt: true, endsAt: true, reason: true },
    }),
  ]);
  return { bookings, blocks };
}

export async function notify(tx: Tx, userId: string, type: NotificationType, title: string, body: string, linkHref: string) {
  // Klient, který kalendář ještě nevidí, nemá dostávat zprávy s odkazem, který nikam nevede.
  const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!user || !calendarEnabledFor(user.role)) return null;
  return tx.notification.create({ data: { userId, type, title, body, linkHref }, select: { id: true } });
}

/** Doplní rezervace pravidelného termínu až do `until`. Zrušené výskyty už znovu nevznikají. */
export async function materializeSeries(tx: Tx, seriesId: string, until: string) {
  const series = await tx.bookingSeries.findUnique({ where: { id: seriesId } });
  if (!series || series.status !== "ACTIVE") return 0;
  const from = series.generatedUntil && series.generatedUntil >= series.startDate ? addDays(series.generatedUntil, 1) : series.startDate;
  const today = todayYmd();
  const start = from < today ? today : from;
  if (start > until) return 0;
  const dates = seriesDates(series, start, until);
  if (dates.length === 0) {
    await tx.bookingSeries.update({ where: { id: series.id }, data: { generatedUntil: until } });
    return 0;
  }
  const rangeStart = pragueToUtc(dates[0].ymd, 0);
  const rangeEnd = pragueToUtc(addDays(dates[dates.length - 1].ymd, 1), 0);
  const [existing, blocks] = await Promise.all([
    tx.booking.findMany({ where: { seriesId: series.id, startsAt: { gte: rangeStart, lt: rangeEnd } }, select: { startsAt: true } }),
    tx.calendarBlock.findMany({ where: { trainerId: series.trainerId, startsAt: { lt: rangeEnd }, endsAt: { gt: rangeStart } } }),
  ]);
  const taken = new Set(existing.map((item) => item.startsAt.getTime()));
  let created = 0;
  for (const { ymd } of dates) {
    const startsAt = pragueToUtc(ymd, series.startMinute);
    const endsAt = pragueToUtc(ymd, series.startMinute + series.durationMin);
    if (taken.has(startsAt.getTime())) continue;
    // Dovolená nebo jiná blokace má přednost — ten týden se termín vynechá.
    if (blocks.some((block) => overlaps(block.startsAt, block.endsAt, startsAt, endsAt))) continue;
    await tx.booking.create({
      data: {
        trainerId: series.trainerId,
        clientId: series.clientId,
        seriesId: series.id,
        startsAt,
        endsAt,
        status: "CONFIRMED",
        templateId: series.templateId,
        note: series.note,
        createdBy: "TRAINER",
      },
    });
    created++;
  }
  await tx.bookingSeries.update({ where: { id: series.id }, data: { generatedUntil: until } });
  return created;
}

/** Odečte vstup z karty klienta za tuto rezervaci (jen jednou). */
export async function deductPass(tx: Tx, bookingId: string) {
  const booking = await tx.booking.findUnique({ where: { id: bookingId } });
  if (!booking || booking.passSlot !== null) return false;
  const pass = await tx.trainingPass.findUnique({ where: { clientId: booking.clientId } });
  if (!pass || pass.usedSessions >= pass.totalSessions) return false;
  const slot = pass.usedSessions;
  await tx.trainingPassUsage.create({ data: { trainingPassId: pass.id, slot, usedAt: booking.startsAt } });
  await tx.trainingPass.update({ where: { id: pass.id }, data: { usedSessions: slot + 1 } });
  await tx.booking.update({ where: { id: booking.id }, data: { passSlot: slot } });
  return true;
}

/** Vrátí vstup, který rezervace spotřebovala. Následující políčka se posunou. */
export async function refundPass(tx: Tx, bookingId: string) {
  const booking = await tx.booking.findUnique({ where: { id: bookingId } });
  if (!booking || booking.passSlot === null) return false;
  const pass = await tx.trainingPass.findUnique({ where: { clientId: booking.clientId } });
  await tx.booking.update({ where: { id: booking.id }, data: { passSlot: null } });
  if (!pass || booking.passSlot >= pass.usedSessions) return false;
  const removedSlot = booking.passSlot;
  await tx.trainingPassUsage.deleteMany({ where: { trainingPassId: pass.id, slot: removedSlot } });
  const later = await tx.trainingPassUsage.findMany({
    where: { trainingPassId: pass.id, slot: { gt: removedSlot } },
    orderBy: { slot: "asc" },
  });
  for (const usage of later) {
    await tx.trainingPassUsage.update({ where: { id: usage.id }, data: { slot: usage.slot - 1 } });
  }
  await tx.booking.updateMany({
    where: { clientId: booking.clientId, passSlot: { gt: removedSlot } },
    data: { passSlot: { decrement: 1 } },
  });
  await tx.trainingPass.update({ where: { id: pass.id }, data: { usedSessions: Math.max(0, pass.usedSessions - 1) } });
  return true;
}

/** Dá vědět klientům na čekací listině, že se hodina uvolnila. */
export async function notifyWaitlist(tx: Tx, trainerId: string, startsAt: Date, endsAt: Date) {
  const waiting = await tx.waitlistEntry.findMany({
    where: { trainerId, startsAt: { gte: startsAt, lt: endsAt }, notifiedAt: null },
    include: { client: { select: { userId: true } } },
  });
  for (const entry of waiting) {
    await notify(tx, entry.client.userId, "SLOT_FREED", "Uvolnil se termín", `${bookingLabel(entry.startsAt)} je volno. Kdo se zapíše dřív, ten ho má.`, "/terminy");
    await tx.waitlistEntry.update({ where: { id: entry.id }, data: { notifiedAt: new Date() } });
  }
}

const lastSync = new Map<string, number>();

/**
 * Údržba kalendáře při otevření aplikace — appka nemá plánovač úloh:
 * doplní pravidelné termíny, uzavře proběhlé tréninky (odečte vstup)
 * a pošle připomínky na zítřek. Pro jednoho trenéra nejvýš jednou za minutu.
 */
export async function syncCalendar(trainerId: string, options: { force?: boolean } = {}) {
  const nowMs = Date.now();
  if (!options.force && nowMs - (lastSync.get(trainerId) ?? 0) < 60_000) return;
  lastSync.set(trainerId, nowMs);
  const now = new Date(nowMs);
  try {
    const rules = await getRules(db, trainerId);
    const until = addDays(todayYmd(now), SERIES_HORIZON_DAYS);
    const series = await db.bookingSeries.findMany({
      where: { trainerId, status: "ACTIVE", OR: [{ generatedUntil: null }, { generatedUntil: { lt: until } }] },
      select: { id: true },
    });
    for (const item of series) {
      await db.$transaction((tx) => materializeSeries(tx, item.id, until));
    }

    const finished = await db.booking.findMany({
      where: { trainerId, status: "CONFIRMED", attendance: null, endsAt: { lte: now } },
      select: { id: true },
      take: 200,
    });
    for (const booking of finished) {
      await db.$transaction(async (tx) => {
        const updated = await tx.booking.updateMany({ where: { id: booking.id, attendance: null }, data: { attendance: "ATTENDED" } });
        // Dokud kalendář nemají klienti, trenér odškrtává karty ručně — automat by vstup strhl podruhé.
        if (updated.count === 1 && rules.autoDeductPass && calendarEnabledFor("CLIENT")) await deductPass(tx, booking.id);
      });
    }

    // Nepotvrzené žádosti, jejichž čas už proběhl, propadnou.
    await db.booking.updateMany({ where: { trainerId, status: "PENDING", startsAt: { lte: now } }, data: { status: "DECLINED" } });

    const soon = await db.booking.findMany({
      where: { trainerId, status: "CONFIRMED", reminderSentAt: null, startsAt: { gt: now, lte: new Date(nowMs + 24 * 3_600_000) } },
      include: { client: { select: { userId: true } } },
    });
    for (const booking of soon) {
      await db.$transaction(async (tx) => {
        const claimed = await tx.booking.updateMany({ where: { id: booking.id, reminderSentAt: null }, data: { reminderSentAt: now } });
        if (claimed.count === 1) {
          const day = pragueParts(booking.startsAt).ymd === todayYmd(now) ? "Dnes" : "Zítra";
          await notify(tx, booking.client.userId, "BOOKING_REMINDER", "Připomínka tréninku", `${day} v ${timeLabel(booking.startsAt)} máš trénink.`, "/terminy");
        }
      });
    }
  } catch (error) {
    // Údržba nesmí shodit stránku — příště se zkusí znovu.
    lastSync.delete(trainerId);
    console.error("syncCalendar", error);
  }
}
