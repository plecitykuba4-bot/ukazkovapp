"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { requireCalendarTrainer } from "@/server/calendar/access";
import {
  deductPass,
  getRules,
  loadConflicts,
  lockTrainerCalendar,
  materializeSeries,
  notify,
  notifyWaitlist,
  refundPass,
  SERIES_HORIZON_DAYS,
  syncCalendar,
} from "@/server/calendar/service";
import { checkTrainerBooking, fitsInRanges, rangesForWeekday } from "@/lib/calendar/slots";
import { addDays, bookingLabel, everyWeekdayLabel, isYmd, minutesLabel, pragueParts, pragueToUtc, todayYmd, weekdayOf } from "@/lib/calendar/time";

export type MoveUndo = { bookingId: string; newBookingId: string | null; ymd: string; startMinute: number; notificationId: string };
export type CalendarResult = { ok: true; message?: string; undo?: MoveUndo; outside?: { key: string; clientName: string; label: string; count: number }[] } | { ok: false; error: string; conflicts?: number };

const GENERIC_ERROR = "Něco se nepovedlo. Zkuste to prosím znovu.";
const ymdSchema = z.string().refine(isYmd, "Neplatné datum.");
const minuteSchema = z.number().int().min(0).max(24 * 60);

function refresh() {
  for (const path of ["/kalendar", "/kalendar/nastaveni", "/terminy", "/prehled", "/dnes", "/karta", "/karty"]) revalidatePath(path);
}

class UserError extends Error {}

async function run(name: string, work: () => Promise<CalendarResult>): Promise<CalendarResult> {
  try {
    const result = await work();
    if (result.ok) refresh();
    return result;
  } catch (error) {
    if (error instanceof UserError) return { ok: false, error: error.message };
    console.error(name, error);
    return { ok: false, error: GENERIC_ERROR };
  }
}

// ------------------------------------------------------------ pracovní doba

const RangesSchema = z
  .array(z.object({ weekday: z.number().int().min(1).max(7), startMinute: minuteSchema, endMinute: minuteSchema }))
  .max(21);

export async function saveWorkingHoursAction(ranges: { weekday: number; startMinute: number; endMinute: number }[]): Promise<CalendarResult> {
  const trainer = await requireCalendarTrainer();
  const parsed = RangesSchema.safeParse(ranges);
  if (!parsed.success) return { ok: false, error: "Pracovní doba má neplatný formát." };
  for (let weekday = 1; weekday <= 7; weekday++) {
    const day = parsed.data.filter((r) => r.weekday === weekday).sort((a, b) => a.startMinute - b.startMinute);
    for (const [index, item] of day.entries()) {
      if (item.endMinute <= item.startMinute) return { ok: false, error: "Konec musí být později než začátek." };
      if (index > 0 && item.startMinute < day[index - 1].endMinute) return { ok: false, error: "Časy v jednom dni se překrývají." };
    }
  }
  return run("saveWorkingHoursAction", async () => {
    await db.$transaction([
      db.availabilityRange.deleteMany({ where: { trainerId: trainer.trainerId } }),
      db.availabilityRange.createMany({ data: parsed.data.map((r) => ({ ...r, trainerId: trainer.trainerId })) }),
    ]);
    const outside = (await findOutsideHours(trainer.trainerId)).items;
    return { ok: true, message: "Pracovní doba je uložená.", outside };
  });
}

const RulesSchema = z.object({
  slotMinutes: z.number().int().refine((v) => [30, 45, 60, 90, 120].includes(v)),
  capacity: z.number().int().min(1).max(20),
  bookingLeadHours: z.number().int().min(0).max(168),
  bookingHorizonDays: z.number().int().min(1).max(90),
  cancelHours: z.number().int().min(0).max(168),
  requireApproval: z.boolean(),
  autoDeductPass: z.boolean(),
});

export async function saveCalendarRulesAction(values: z.infer<typeof RulesSchema>): Promise<CalendarResult> {
  const trainer = await requireCalendarTrainer();
  const parsed = RulesSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: "Některé nastavení má neplatnou hodnotu." };
  return run("saveCalendarRulesAction", async () => {
    await db.trainerSchedule.upsert({
      where: { trainerId: trainer.trainerId },
      create: { trainerId: trainer.trainerId, ...parsed.data },
      update: parsed.data,
    });
    return { ok: true, message: "Pravidla jsou uložená." };
  });
}

// ----------------------------------------------------------------- blokace

const BlockSchema = z.object({
  ymd: ymdSchema,
  startMinute: minuteSchema,
  endYmd: ymdSchema,
  endMinute: minuteSchema,
  reason: z.string().trim().max(80).nullable(),
  cancelOverlapping: z.boolean(),
});

/**
 * Zabere čas (zubař, dovolená). Pokud v té době už někdo má trénink,
 * nejdřív vrátí počet střetů; trenér pak potvrdí jejich zrušení.
 */
export async function addBlockAction(values: z.infer<typeof BlockSchema>): Promise<CalendarResult> {
  const trainer = await requireCalendarTrainer();
  const parsed = BlockSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: "Zkontrolujte datum a čas." };
  const startsAt = pragueToUtc(parsed.data.ymd, parsed.data.startMinute);
  const endsAt = pragueToUtc(parsed.data.endYmd, parsed.data.endMinute);
  if (endsAt <= startsAt) return { ok: false, error: "Konec musí být později než začátek." };
  if (endsAt.getTime() - startsAt.getTime() > 92 * 86_400_000) return { ok: false, error: "Najednou jde zabrat nejvýš 3 měsíce." };
  const reason = parsed.data.reason || null;

  return run("addBlockAction", async () =>
    db.$transaction(async (tx) => {
      await lockTrainerCalendar(tx, trainer.trainerId);
      const overlapping = await tx.booking.findMany({
        where: { trainerId: trainer.trainerId, status: { in: ["PENDING", "CONFIRMED"] }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
        include: { client: { select: { userId: true } } },
      });
      if (overlapping.length > 0 && !parsed.data.cancelOverlapping) {
        return { ok: false, error: "V tu dobu už má někdo trénink.", conflicts: overlapping.length } as CalendarResult;
      }
      for (const booking of overlapping) {
        await tx.booking.update({ where: { id: booking.id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledBy: "TRAINER" } });
        await notify(tx, booking.client.userId, "BOOKING_CANCELLED", "Trénink je zrušený", `Trenér zrušil trénink ${bookingLabel(booking.startsAt)}. Vstup se neodečítá.`, "/terminy");
      }
      await tx.calendarBlock.create({ data: { trainerId: trainer.trainerId, startsAt, endsAt, reason } });
      return { ok: true, message: overlapping.length ? `Obsazeno. Zrušeno tréninků: ${overlapping.length}.` : "Označeno jako obsazeno." } as CalendarResult;
    }),
  );
}

export async function removeBlockAction(blockId: string): Promise<CalendarResult> {
  const trainer = await requireCalendarTrainer();
  return run("removeBlockAction", async () => {
    const block = await db.calendarBlock.findFirst({ where: { id: blockId, trainerId: trainer.trainerId } });
    if (!block) return { ok: false, error: "Blokace nebyla nalezena." };
    await db.$transaction(async (tx) => {
      await tx.calendarBlock.delete({ where: { id: block.id } });
      await notifyWaitlist(tx, trainer.trainerId, block.startsAt, block.endsAt);
    });
    return { ok: true, message: "Čas je zase volný." };
  });
}

// --------------------------------------------------------------- rezervace

const CreateSchema = z.object({
  clientId: z.string().min(1),
  ymd: ymdSchema,
  startMinute: minuteSchema,
  durationMin: z.number().int().min(15).max(240),
  repeat: z.enum(["ONCE", "WEEKLY", "BIWEEKLY"]),
  // Dny v týdnu pro pravidelný trénink (1 = Po). Den vybraného čtverečku je vždy mezi nimi.
  weekdays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
  until: z.enum(["NONE", "DATE", "COUNT"]),
  untilDate: ymdSchema.nullable(),
  count: z.number().int().min(2).max(104).nullable(),
  templateId: z.string().nullable(),
  note: z.string().trim().max(200).nullable(),
});

const SHORT_DAYS = ["Po", "Út", "St", "Čt", "Pá", "So", "Ne"];

export async function createBookingAction(values: z.infer<typeof CreateSchema>): Promise<CalendarResult> {
  const trainer = await requireCalendarTrainer();
  const parsed = CreateSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: "Vyplňte klienta, čas a délku tréninku." };
  const input = parsed.data;
  if (input.startMinute + input.durationMin > 24 * 60) return { ok: false, error: "Trénink musí skončit do půlnoci." };
  if (input.repeat !== "ONCE" && input.until === "DATE" && (!input.untilDate || input.untilDate < input.ymd)) {
    return { ok: false, error: "Datum konce musí být po prvním tréninku." };
  }

  return run("createBookingAction", async () => {
    const client = await db.client.findFirst({
      where: { id: input.clientId, trainerId: trainer.trainerId },
      include: { user: { select: { id: true, name: true } } },
    });
    if (!client) return { ok: false, error: "Klient nebyl nalezen." };
    if (input.templateId) {
      const template = await db.workoutTemplate.findFirst({ where: { id: input.templateId, trainerId: trainer.trainerId, clientId: client.id } });
      if (!template) return { ok: false, error: "Trénink z plánu nebyl nalezen." };
    }
    const startsAt = pragueToUtc(input.ymd, input.startMinute);
    if (startsAt.getTime() < Date.now() - 60 * 60_000) return { ok: false, error: "Do minulosti trénink přidat nejde." };

    // První termín každého vybraného dne (od zvoleného data dál).
    const baseWeekday = weekdayOf(input.ymd);
    const weekdays = input.repeat === "ONCE" ? [baseWeekday] : [...new Set([baseWeekday, ...(input.weekdays ?? [])])].sort((x, y) => x - y);
    const firsts = weekdays.map((weekday) => {
      const ymd = addDays(input.ymd, (weekday - baseWeekday + 7) % 7);
      return { weekday, ymd, startsAt: pragueToUtc(ymd, input.startMinute), endsAt: pragueToUtc(ymd, input.startMinute + input.durationMin) };
    });

    return db.$transaction(async (tx) => {
      await lockTrainerCalendar(tx, trainer.trainerId);
      const rules = await getRules(tx, trainer.trainerId);
      for (const first of firsts) {
        const conflicts = await loadConflicts(tx, trainer.trainerId, first.startsAt, first.endsAt);
        const check = checkTrainerBooking({ startsAt: first.startsAt, endsAt: first.endsAt, capacity: rules.capacity, ...conflicts, clientId: client.id });
        if (!check.ok) {
          const prefix = firsts.length > 1 ? `${SHORT_DAYS[first.weekday - 1]} ${minutesLabel(input.startMinute)}: ` : "";
          return { ok: false, error: prefix + check.reason } as CalendarResult;
        }
      }

      if (input.repeat === "ONCE") {
        await tx.booking.create({
          data: { trainerId: trainer.trainerId, clientId: client.id, startsAt, endsAt: firsts[0].endsAt, status: "CONFIRMED", templateId: input.templateId, note: input.note || null, createdBy: "TRAINER" },
        });
        await notify(tx, client.user.id, "BOOKING_NEW", "Nový trénink v kalendáři", `Trenér tě zapsal na ${bookingLabel(startsAt)}.`, "/terminy");
        return { ok: true, message: "Trénink je v kalendáři." } as CalendarResult;
      }

      const intervalWeeks = input.repeat === "BIWEEKLY" ? 2 : 1;
      let created = 0;
      for (const first of firsts) {
        const series = await tx.bookingSeries.create({
          data: {
            trainerId: trainer.trainerId,
            clientId: client.id,
            weekday: first.weekday,
            startMinute: input.startMinute,
            durationMin: input.durationMin,
            intervalWeeks,
            startDate: first.ymd,
            endDate: input.until === "DATE" ? input.untilDate : null,
            occurrences: input.until === "COUNT" ? input.count : null,
            status: "ACTIVE",
            templateId: input.templateId,
            note: input.note || null,
          },
        });
        created += await materializeSeries(tx, series.id, addDays(todayYmd(), SERIES_HORIZON_DAYS));
      }
      const every =
        firsts.length > 1
          ? `${intervalWeeks === 2 ? "každý druhý týden" : "každý týden"} (${firsts.map((f) => SHORT_DAYS[f.weekday - 1]).join(", ")})`
          : everyWeekdayLabel(baseWeekday, intervalWeeks);
      await notify(tx, client.user.id, "BOOKING_NEW", "Pravidelný trénink", `Trenér ti zapsal trénink ${every} v ${minutesLabel(input.startMinute)}, poprvé ${bookingLabel(firsts[0].startsAt)}.`, "/terminy");
      return { ok: true, message: `Uloženo. V kalendáři je ${created}× dopředu.` } as CalendarResult;
    });
  });
}

async function ownedBooking(bookingId: string, trainerId: string) {
  return db.booking.findFirst({
    where: { id: bookingId, trainerId },
    include: { client: { select: { userId: true, user: { select: { name: true } } } } },
  });
}

/** Zruší jeden termín, nebo i všechny další z pravidelné řady. */
export async function cancelBookingAction(bookingId: string, scope: "ONE" | "FOLLOWING"): Promise<CalendarResult> {
  const trainer = await requireCalendarTrainer();
  return run("cancelBookingAction", async () => {
    const booking = await ownedBooking(bookingId, trainer.trainerId);
    if (!booking || !["PENDING", "CONFIRMED"].includes(booking.status)) return { ok: false, error: "Termín už není aktivní." };
    return db.$transaction(async (tx) => {
      const targets =
        scope === "FOLLOWING" && booking.seriesId
          ? await tx.booking.findMany({ where: { seriesId: booking.seriesId, startsAt: { gte: booking.startsAt }, status: { in: ["PENDING", "CONFIRMED"] } } })
          : [booking];
      for (const item of targets) {
        await tx.booking.update({ where: { id: item.id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledBy: "TRAINER" } });
        await refundPass(tx, item.id);
        await notifyWaitlist(tx, trainer.trainerId, item.startsAt, item.endsAt);
      }
      if (scope === "FOLLOWING" && booking.seriesId) {
        const lastDay = addDays(pragueParts(booking.startsAt).ymd, -1);
        await tx.bookingSeries.update({ where: { id: booking.seriesId }, data: { status: "ENDED", endDate: lastDay } });
        await notify(tx, booking.client.userId, "BOOKING_CANCELLED", "Pravidelný trénink končí", `Trenér ukončil pravidelný trénink od ${bookingLabel(booking.startsAt)}.`, "/terminy");
      } else {
        await notify(tx, booking.client.userId, "BOOKING_CANCELLED", "Trénink je zrušený", `Trenér zrušil trénink ${bookingLabel(booking.startsAt)}. Vstup se neodečítá.`, "/terminy");
      }
      return { ok: true, message: targets.length > 1 ? `Zrušeno ${targets.length} termínů.` : "Termín je zrušený." } as CalendarResult;
    });
  });
}

const MoveSchema = z.object({ bookingId: z.string(), ymd: ymdSchema, startMinute: minuteSchema });

/** Přesune jeden termín na jiný čas (u pravidelného jen tento výskyt). */
export async function moveBookingAction(values: z.infer<typeof MoveSchema>): Promise<CalendarResult> {
  const trainer = await requireCalendarTrainer();
  const parsed = MoveSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: "Vyberte nový čas." };
  return run("moveBookingAction", async () => {
    const booking = await ownedBooking(parsed.data.bookingId, trainer.trainerId);
    if (!booking || !["PENDING", "CONFIRMED"].includes(booking.status)) return { ok: false, error: "Termín už není aktivní." };
    const duration = booking.endsAt.getTime() - booking.startsAt.getTime();
    const startsAt = pragueToUtc(parsed.data.ymd, parsed.data.startMinute);
    const endsAt = new Date(startsAt.getTime() + duration);
    if (startsAt.getTime() < Date.now()) return { ok: false, error: "Do minulosti trénink přesunout nejde." };
    return db.$transaction(async (tx) => {
      await lockTrainerCalendar(tx, trainer.trainerId);
      const rules = await getRules(tx, trainer.trainerId);
      const conflicts = await loadConflicts(tx, trainer.trainerId, startsAt, endsAt);
      const check = checkTrainerBooking({ startsAt, endsAt, capacity: rules.capacity, ...conflicts, clientId: booking.clientId, ignoreBookingIds: [booking.id] });
      if (!check.ok) return { ok: false, error: check.reason } as CalendarResult;
      // Přesunutý výskyt už nepatří do řady — jinak by ho údržba vytvořila znovu
      // v původním čase. Původní čas zůstane v řadě jako zrušený.
      let newBookingId: string | null = null;
      if (booking.seriesId) {
        await tx.booking.update({ where: { id: booking.id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledBy: "TRAINER" } });
        const moved = await tx.booking.create({
          data: { trainerId: booking.trainerId, clientId: booking.clientId, startsAt, endsAt, status: "CONFIRMED", templateId: booking.templateId, note: booking.note, createdBy: "TRAINER" },
        });
        newBookingId = moved.id;
      } else {
        await tx.booking.update({ where: { id: booking.id }, data: { startsAt, endsAt, status: "CONFIRMED", reminderSentAt: null } });
      }
      const notification = await notify(tx, booking.client.userId, "BOOKING_CHANGED", "Trénink je přesunutý", `Z ${bookingLabel(booking.startsAt)} na ${bookingLabel(startsAt)}.`, "/terminy");
      const from = pragueParts(booking.startsAt);
      return {
        ok: true,
        message: `Přesunuto na ${bookingLabel(startsAt)}.`,
        undo: { bookingId: booking.id, newBookingId, ymd: from.ymd, startMinute: from.minutes, notificationId: notification?.id ?? "" },
      } as CalendarResult;
    });
  });
}

/** Docházka po tréninku. Neúčast vstup strhne, omluva ho vrátí. */
export async function setAttendanceAction(bookingId: string, attendance: "ATTENDED" | "NO_SHOW" | "EXCUSED"): Promise<CalendarResult> {
  const trainer = await requireCalendarTrainer();
  if (!["ATTENDED", "NO_SHOW", "EXCUSED"].includes(attendance)) return { ok: false, error: GENERIC_ERROR };
  return run("setAttendanceAction", async () => {
    const booking = await ownedBooking(bookingId, trainer.trainerId);
    if (!booking || booking.status !== "CONFIRMED") return { ok: false, error: "Termín nebyl nalezen." };
    if (booking.startsAt.getTime() > Date.now()) return { ok: false, error: "Docházku jde zapsat až po začátku tréninku." };
    await db.$transaction(async (tx) => {
      await tx.booking.update({ where: { id: booking.id }, data: { attendance } });
      if (attendance === "EXCUSED") await refundPass(tx, booking.id);
      else await deductPass(tx, booking.id);
    });
    const labels = { ATTENDED: "Trénink proběhl.", NO_SHOW: "Zapsaná neúčast.", EXCUSED: "Omluveno, vstup je vrácený." };
    return { ok: true, message: labels[attendance] };
  });
}

/** Schválí nebo zamítne žádost klienta o termín. */
export async function decideBookingAction(bookingId: string, approve: boolean): Promise<CalendarResult> {
  const trainer = await requireCalendarTrainer();
  return run("decideBookingAction", async () => {
    const booking = await ownedBooking(bookingId, trainer.trainerId);
    if (!booking || booking.status !== "PENDING") return { ok: false, error: "Žádost už není aktivní." };
    await db.$transaction(async (tx) => {
      await tx.booking.update({ where: { id: booking.id }, data: { status: approve ? "CONFIRMED" : "DECLINED" } });
      if (!approve) await notifyWaitlist(tx, trainer.trainerId, booking.startsAt, booking.endsAt);
      await notify(
        tx,
        booking.client.userId,
        approve ? "BOOKING_NEW" : "BOOKING_CANCELLED",
        approve ? "Trénink je potvrzený" : "Termín nevyšel",
        approve ? `Trenér potvrdil ${bookingLabel(booking.startsAt)}.` : `Trenér nemůže ${bookingLabel(booking.startsAt)}. Zkus jiný čas.`,
        "/terminy",
      );
    });
    return { ok: true, message: approve ? "Potvrzeno." : "Zamítnuto." };
  });
}

/** Schválí nebo zamítne žádost klienta o pravidelný termín. */
export async function decideSeriesAction(seriesId: string, approve: boolean): Promise<CalendarResult> {
  const trainer = await requireCalendarTrainer();
  return run("decideSeriesAction", async () => {
    const series = await db.bookingSeries.findFirst({
      where: { id: seriesId, trainerId: trainer.trainerId, status: "REQUESTED" },
      include: { client: { select: { userId: true } } },
    });
    if (!series) return { ok: false, error: "Žádost už není aktivní." };
    const startsAt = pragueToUtc(series.startDate, series.startMinute);
    await db.$transaction(async (tx) => {
      await lockTrainerCalendar(tx, trainer.trainerId);
      await tx.bookingSeries.update({ where: { id: series.id }, data: { status: approve ? "ACTIVE" : "ENDED" } });
      if (approve) await materializeSeries(tx, series.id, addDays(todayYmd(), SERIES_HORIZON_DAYS));
      await notify(
        tx,
        series.client.userId,
        approve ? "BOOKING_NEW" : "BOOKING_CANCELLED",
        approve ? "Pravidelný trénink potvrzený" : "Pravidelný termín nevyšel",
        approve ? `Od ${bookingLabel(startsAt)} máš tenhle čas každý týden.` : "Trenér nemůže tenhle čas každý týden. Jednotlivý termín ti zůstává.",
        "/terminy",
      );
    });
    return { ok: true, message: approve ? "Pravidelný termín je v kalendáři." : "Žádost zamítnuta." };
  });
}

/** Soukromý odkaz pro odběr kalendáře v telefonu. Nový odkaz zneplatní starý. */
export async function regenerateCalendarLinkAction(): Promise<CalendarResult> {
  const trainer = await requireCalendarTrainer();
  return run("regenerateCalendarLinkAction", async () => {
    await db.user.update({ where: { id: trainer.id }, data: { calendarToken: randomBytes(24).toString("base64url") } });
    return { ok: true, message: "Odkaz je připravený." };
  });
}

export async function refreshCalendarAction(): Promise<void> {
  const trainer = await requireCalendarTrainer();
  await syncCalendar(trainer.trainerId, { force: true });
}

const UndoSchema = z.object({ bookingId: z.string(), newBookingId: z.string().nullable(), ymd: ymdSchema, startMinute: minuteSchema, notificationId: z.string() });

/**
 * Vrátí omylem přesunutý trénink na původní čas. Upozornění o přesunu
 * se smaže, aby klient nedostal dvě zprávy za sebou.
 */
export async function undoMoveAction(values: MoveUndo): Promise<CalendarResult> {
  const trainer = await requireCalendarTrainer();
  const parsed = UndoSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: GENERIC_ERROR };
  const undo = parsed.data;
  return run("undoMoveAction", async () => {
    const original = await ownedBooking(undo.bookingId, trainer.trainerId);
    if (!original) return { ok: false, error: "Termín nebyl nalezen." };
    const startsAt = pragueToUtc(undo.ymd, undo.startMinute);
    return db.$transaction(async (tx) => {
      await lockTrainerCalendar(tx, trainer.trainerId);
      const rules = await getRules(tx, trainer.trainerId);
      if (undo.newBookingId) {
        const moved = await tx.booking.findFirst({ where: { id: undo.newBookingId, trainerId: trainer.trainerId, status: "CONFIRMED" } });
        if (!moved) return { ok: false, error: "Přesun už vrátit nejde." } as CalendarResult;
        const conflicts = await loadConflicts(tx, trainer.trainerId, original.startsAt, original.endsAt);
        const check = checkTrainerBooking({ startsAt: original.startsAt, endsAt: original.endsAt, capacity: rules.capacity, ...conflicts, clientId: original.clientId, ignoreBookingIds: [moved.id] });
        if (!check.ok) return { ok: false, error: `Původní čas už je obsazený. ${check.reason}` } as CalendarResult;
        await tx.booking.delete({ where: { id: moved.id } });
        await tx.booking.update({ where: { id: original.id }, data: { status: "CONFIRMED", cancelledAt: null, cancelledBy: null } });
      } else {
        const endsAt = new Date(startsAt.getTime() + (original.endsAt.getTime() - original.startsAt.getTime()));
        const conflicts = await loadConflicts(tx, trainer.trainerId, startsAt, endsAt);
        const check = checkTrainerBooking({ startsAt, endsAt, capacity: rules.capacity, ...conflicts, clientId: original.clientId, ignoreBookingIds: [original.id] });
        if (!check.ok) return { ok: false, error: `Původní čas už je obsazený. ${check.reason}` } as CalendarResult;
        await tx.booking.update({ where: { id: original.id }, data: { startsAt, endsAt, status: "CONFIRMED", reminderSentAt: null } });
      }
      await tx.notification.deleteMany({ where: { id: undo.notificationId, userId: original.client.userId } });
      return { ok: true, message: "Přesun je vrácený." } as CalendarResult;
    });
  });
}

// ------------------------------------------------- tréninky mimo pracovní dobu

export type OutsideItem = { key: string; clientName: string; label: string; count: number };

/**
 * Budoucí tréninky, které po změně pracovní doby leží mimo ni. Pravidelné
 * termíny se sloučí do jednoho řádku („každé úterý v 17:00“).
 */
async function findOutsideHours(trainerId: string) {
  const [ranges, bookings] = await Promise.all([
    db.availabilityRange.findMany({ where: { trainerId } }),
    db.booking.findMany({
      where: { trainerId, status: { in: ["PENDING", "CONFIRMED"] }, startsAt: { gt: new Date() } },
      include: { client: { select: { userId: true, user: { select: { name: true } } } }, series: true },
      orderBy: { startsAt: "asc" },
    }),
  ]);
  const outside = bookings.filter((b) => {
    const s = pragueParts(b.startsAt);
    const e = pragueParts(b.endsAt);
    const end = e.ymd === s.ymd ? e.minutes : 24 * 60;
    return !fitsInRanges(rangesForWeekday(ranges, s.weekday), s.minutes, end);
  });
  const items = new Map<string, OutsideItem>();
  for (const b of outside) {
    const key = b.seriesId ?? b.id;
    const existing = items.get(key);
    if (existing) {
      existing.count++;
      continue;
    }
    items.set(key, {
      key,
      clientName: b.client.user.name,
      label: b.series ? `${everyWeekdayLabel(b.series.weekday, b.series.intervalWeeks)} v ${minutesLabel(b.series.startMinute)}` : bookingLabel(b.startsAt),
      count: 1,
    });
  }
  return { bookings: outside, items: [...items.values()] };
}

export async function getOutsideHoursAction(): Promise<OutsideItem[]> {
  const trainer = await requireCalendarTrainer();
  return (await findOutsideHours(trainer.trainerId)).items;
}

/** Zruší tréninky mimo pracovní dobu (pravidelné ukončí) a dá klientům vědět. */
export async function cancelOutsideHoursAction(): Promise<CalendarResult> {
  const trainer = await requireCalendarTrainer();
  return run("cancelOutsideHoursAction", async () => {
    const { bookings } = await findOutsideHours(trainer.trainerId);
    if (bookings.length === 0) return { ok: true, message: "Nic mimo pracovní dobu není." };
    const notified = new Set<string>();
    await db.$transaction(async (tx) => {
      for (const booking of bookings) {
        await tx.booking.update({ where: { id: booking.id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledBy: "TRAINER" } });
        await refundPass(tx, booking.id);
      }
      const seriesIds = [...new Set(bookings.map((b) => b.seriesId).filter((id): id is string => id !== null))];
      if (seriesIds.length) await tx.bookingSeries.updateMany({ where: { id: { in: seriesIds }, trainerId: trainer.trainerId }, data: { status: "ENDED" } });
      for (const booking of bookings) {
        const key = booking.seriesId ?? booking.id;
        if (notified.has(key)) continue;
        notified.add(key);
        const what = booking.series
          ? `pravidelný trénink ${everyWeekdayLabel(booking.series.weekday, booking.series.intervalWeeks)} v ${minutesLabel(booking.series.startMinute)} končí`
          : `trénink ${bookingLabel(booking.startsAt)} je zrušený`;
        await notify(tx, booking.client.userId, "BOOKING_CANCELLED", "Změna pracovní doby", `Trenér změnil pracovní dobu, ${what}. Vyber si prosím jiný čas.`, "/terminy");
      }
    });
    return { ok: true, message: `Zrušeno ${bookings.length} tréninků, klienti dostali zprávu.` };
  });
}
