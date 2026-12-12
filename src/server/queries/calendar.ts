import "server-only";

import { db } from "@/server/db";
import { getRules } from "@/server/calendar/service";
import { buildDayCells, freeCancelDeadline, HOLDING_STATUSES, rangesForWeekday, visibleHours, type HourCell } from "@/lib/calendar/slots";
import {
  addDays,
  bookingLabel,
  capitalize,
  DAY_SHORT,
  everyWeekdayLabel,
  dayNumber,
  minutesLabel,
  pragueParts,
  pragueToUtc,
  timeLabel,
  todayYmd,
  weekDays,
  weekdayOf,
  type Ymd,
} from "@/lib/calendar/time";

/**
 * Data pro obrazovky kalendáře. Čtverečky se počítají na serveru, klient
 * dostane hotový popis — v prohlížeči se nic nepřepočítává v jiném pásmu.
 */

export type CellItem = {
  bookingId: string;
  clientId: string;
  clientName: string;
  initials: string;
  status: string;
  attendance: string | null;
  recurring: boolean;
  seriesId: string | null;
  timeRange: string;
  startsHere: boolean;
  note: string | null;
  templateName: string | null;
  past: boolean;
};

export type TrainerCell = {
  ymd: Ymd;
  hour: number;
  label: string;
  inHours: boolean;
  bookable: boolean;
  past: boolean;
  items: CellItem[];
  block: { id: string; reason: string | null; range: string } | null;
  capacity: number;
};

export type TrainerDay = { ymd: Ymd; short: string; day: number; isToday: boolean; count: number; cells: TrainerCell[] };

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : (parts[0]?.[1] ?? ""))).toLocaleUpperCase("cs");
}

function rangeLabel(startsAt: Date, endsAt: Date): string {
  const a = pragueParts(startsAt);
  const b = pragueParts(endsAt);
  if (a.ymd === b.ymd) return `${minutesLabel(a.minutes)}–${minutesLabel(b.minutes)}`;
  return `${bookingLabel(startsAt)} – ${bookingLabel(endsAt)}`;
}

export async function getTrainerCalendar(trainerId: string, monday: Ymd) {
  const now = new Date();
  const today = todayYmd(now);
  const days = weekDays(monday);
  const from = pragueToUtc(monday, 0);
  const to = pragueToUtc(addDays(monday, 7), 0);

  const [rules, ranges, blocks, bookings, clients, templates, pendingBookings, requestedSeries, waitlist, upcomingBlocks, frequency] = await Promise.all([
    getRules(db, trainerId),
    db.availabilityRange.findMany({ where: { trainerId } }),
    db.calendarBlock.findMany({ where: { trainerId, startsAt: { lt: to }, endsAt: { gt: from } }, orderBy: { startsAt: "asc" } }),
    db.booking.findMany({
      where: { trainerId, status: { in: HOLDING_STATUSES }, startsAt: { lt: to }, endsAt: { gt: from } },
      include: { client: { include: { user: { select: { name: true } } } }, template: { select: { name: true } } },
      orderBy: { startsAt: "asc" },
    }),
    db.client.findMany({
      where: { trainerId, status: "ACTIVE" },
      include: { user: { select: { name: true } }, trainingPass: { select: { totalSessions: true, usedSessions: true } } },
      orderBy: { user: { name: "asc" } },
    }),
    db.workoutTemplate.findMany({ where: { trainerId, clientId: { not: null } }, select: { id: true, name: true, clientId: true }, orderBy: { name: "asc" } }),
    db.booking.findMany({
      where: { trainerId, status: "PENDING", startsAt: { gt: now } },
      include: { client: { include: { user: { select: { name: true } } } } },
      orderBy: { startsAt: "asc" },
    }),
    db.bookingSeries.findMany({
      where: { trainerId, status: "REQUESTED" },
      include: { client: { include: { user: { select: { name: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    db.waitlistEntry.groupBy({ by: ["startsAt"], where: { trainerId, startsAt: { gte: from, lt: to } }, _count: true }),
    db.calendarBlock.findMany({ where: { trainerId, endsAt: { gt: now } }, orderBy: { startsAt: "asc" }, take: 30 }),
    // Jak často kdo chodí (posledních 60 dní a nejbližší 4 týdny) — častí klienti jsou ve výběru první.
    db.booking.groupBy({
      by: ["clientId"],
      where: { trainerId, status: { in: ["CONFIRMED", "PENDING"] }, startsAt: { gte: new Date(now.getTime() - 60 * 86_400_000), lt: new Date(now.getTime() + 28 * 86_400_000) } },
      _count: true,
    }),
  ]);

  const extra = bookings.map((booking) => {
    const s = pragueParts(booking.startsAt);
    const e = pragueParts(booking.endsAt);
    return { start: s.minutes, end: e.ymd === s.ymd ? e.minutes : 24 * 60 };
  });
  const hours = visibleHours(ranges, extra);
  const waitByTime = new Map(waitlist.map((entry) => [entry.startsAt.getTime(), entry._count]));

  const weekDaysData: TrainerDay[] = days.map((ymd, index) => {
    const dayRanges = rangesForWeekday(ranges, weekdayOf(ymd));
    const cells = buildDayCells({ ymd, hours, ranges: dayRanges, blocks, bookings, slotMinutes: rules.slotMinutes, now });
    return {
      ymd,
      short: DAY_SHORT[index],
      day: dayNumber(ymd),
      isToday: ymd === today,
      count: bookings.filter((b) => pragueParts(b.startsAt).ymd === ymd).length,
      cells: cells.map((cell) => toTrainerCell(cell, bookings, rules.capacity)),
    };
  });

  const passLeft = new Map(clients.map((c) => [c.id, c.trainingPass ? Math.max(0, c.trainingPass.totalSessions - c.trainingPass.usedSessions) : null]));

  return {
    rules,
    hours,
    days: weekDaysData,
    hasWorkingHours: ranges.length > 0,
    clients: clients
      .map((c) => ({ id: c.id, name: c.user.name, initials: initials(c.user.name), passLeft: passLeft.get(c.id) ?? null, visits: frequency.find((f) => f.clientId === c.id)?._count ?? 0 }))
      .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name, "cs")),
    templates: templates.map((t) => ({ id: t.id, name: t.name, clientId: t.clientId as string })),
    waitlist: Object.fromEntries([...waitByTime].map(([k, v]) => [String(k), v])),
    pending: [
      ...pendingBookings.map((b) => ({ kind: "booking" as const, id: b.id, clientName: b.client.user.name, label: bookingLabel(b.startsAt) })),
      ...requestedSeries.map((s) => ({
        kind: "series" as const,
        id: s.id,
        clientName: s.client.user.name,
        label: `${everyWeekdayLabel(s.weekday, s.intervalWeeks)} v ${minutesLabel(s.startMinute)}, od ${bookingLabel(pragueToUtc(s.startDate, s.startMinute)).split(" · ")[0]}`,
      })),
    ],
    upcomingBlocks: upcomingBlocks.map((b) => ({ id: b.id, reason: b.reason, label: rangeLabel(b.startsAt, b.endsAt), day: bookingLabel(b.startsAt).split(" · ")[0] })),
  };

  function toTrainerCell(cell: HourCell, all: typeof bookings, capacity: number): TrainerCell {
    const block = cell.blocks[0];
    return {
      ymd: cell.ymd,
      hour: cell.hour,
      label: minutesLabel(cell.hour * 60),
      inHours: cell.inHours,
      bookable: cell.bookable,
      past: cell.past,
      capacity,
      block: block ? { id: block.id, reason: block.reason, range: rangeLabel(block.startsAt, block.endsAt) } : null,
      items: cell.bookings.map((b) => {
        const full = all.find((x) => x.id === b.id)!;
        return {
          bookingId: full.id,
          clientId: full.clientId,
          clientName: full.client.user.name,
          initials: initials(full.client.user.name),
          status: full.status,
          attendance: full.attendance,
          recurring: full.seriesId !== null,
          seriesId: full.seriesId,
          timeRange: rangeLabel(full.startsAt, full.endsAt),
          startsHere: full.startsAt.getTime() >= cell.startsAt.getTime(),
          note: full.note,
          templateName: full.template?.name ?? null,
          past: full.startsAt.getTime() <= now.getTime(),
        };
      }),
    };
  }
}

export type TrainerCalendarData = Awaited<ReturnType<typeof getTrainerCalendar>>;

/** Dnešní tréninky pro přehled trenéra. */
export async function getTrainerToday(trainerId: string) {
  const today = todayYmd();
  const bookings = await db.booking.findMany({
    where: { trainerId, status: { in: HOLDING_STATUSES }, startsAt: { gte: pragueToUtc(today, 0), lt: pragueToUtc(addDays(today, 1), 0) } },
    include: { client: { include: { user: { select: { name: true } } } } },
    orderBy: { startsAt: "asc" },
  });
  return bookings.map((b) => ({ id: b.id, time: timeLabel(b.startsAt), name: b.client.user.name, pending: b.status === "PENDING", recurring: b.seriesId !== null }));
}

// ------------------------------------------------------------------ klient

export type ClientSlotState = "free" | "full" | "mine" | "pending" | "blocked";
export type ClientSlot = {
  ymd: Ymd;
  startMinute: number;
  label: string;
  endLabel: string;
  state: ClientSlotState;
  bookingId: string | null;
  recurring: boolean;
  waitlisted: boolean;
  spotsLeft: number;
};

export async function getClientCalendar(clientId: string, trainerId: string) {
  const now = new Date();
  const today = todayYmd(now);
  const rules = await getRules(db, trainerId);
  const lastDay = addDays(today, rules.bookingHorizonDays);
  const from = pragueToUtc(today, 0);
  const to = pragueToUtc(addDays(lastDay, 1), 0);

  const [ranges, blocks, bookings, mine, series, waitlist, pass, trainer] = await Promise.all([
    db.availabilityRange.findMany({ where: { trainerId } }),
    db.calendarBlock.findMany({ where: { trainerId, startsAt: { lt: to }, endsAt: { gt: from } }, select: { id: true, startsAt: true, endsAt: true, reason: true } }),
    db.booking.findMany({
      where: { trainerId, status: { in: HOLDING_STATUSES }, startsAt: { lt: to }, endsAt: { gt: from } },
      select: { id: true, clientId: true, startsAt: true, endsAt: true, status: true, seriesId: true },
    }),
    db.booking.findMany({
      where: { clientId, status: { in: HOLDING_STATUSES }, startsAt: { gt: now } },
      orderBy: { startsAt: "asc" },
      take: 20,
    }),
    db.bookingSeries.findMany({ where: { clientId, status: { in: ["ACTIVE", "REQUESTED"] } }, orderBy: { weekday: "asc" } }),
    db.waitlistEntry.findMany({ where: { clientId, startsAt: { gte: from } }, select: { startsAt: true } }),
    db.trainingPass.findUnique({ where: { clientId }, select: { totalSessions: true, usedSessions: true } }),
    db.trainer.findUnique({ where: { id: trainerId }, select: { user: { select: { name: true } } } }),
  ]);

  const waiting = new Set(waitlist.map((w) => w.startsAt.getTime()));
  const days: { ymd: Ymd; short: string; day: number; isToday: boolean; freeCount: number; slots: ClientSlot[] }[] = [];

  for (let ymd = today; ymd <= lastDay; ymd = addDays(ymd, 1)) {
    const dayRanges = rangesForWeekday(ranges, weekdayOf(ymd));
    const slots: ClientSlot[] = [];
    // Klient vidí jen začátky, kde se celý trénink vejde do pracovní doby,
    // a k nim svoje vlastní tréninky (i ty, které trenér dal mimo ni).
    const starts = new Set<number>();
    for (const range of dayRanges) {
      for (let m = range.startMinute; m + rules.slotMinutes <= range.endMinute; m += 60) starts.add(m);
    }
    for (const b of bookings) {
      if (b.clientId === clientId && pragueParts(b.startsAt).ymd === ymd) starts.add(pragueParts(b.startsAt).minutes);
    }
    for (const startMinute of [...starts].sort((a, b) => a - b)) {
      const startsAt = pragueToUtc(ymd, startMinute);
      const endsAt = pragueToUtc(ymd, startMinute + rules.slotMinutes);
      if (startsAt.getTime() <= now.getTime()) continue;
      const overlapping = bookings.filter((b) => b.startsAt < endsAt && b.endsAt > startsAt);
      const own = overlapping.find((b) => b.clientId === clientId && b.startsAt.getTime() === startsAt.getTime()) ??
        overlapping.find((b) => b.clientId === clientId);
      const blocked = blocks.some((b) => b.startsAt < endsAt && b.endsAt > startsAt);
      const tooSoon = startsAt.getTime() - now.getTime() < rules.bookingLeadHours * 3_600_000;
      let state: ClientSlotState;
      if (own) state = own.status === "PENDING" ? "pending" : "mine";
      else if (blocked || tooSoon) state = "blocked";
      else if (overlapping.length >= rules.capacity) state = "full";
      else state = "free";
      slots.push({
        ymd,
        startMinute,
        label: minutesLabel(startMinute),
        endLabel: minutesLabel(startMinute + rules.slotMinutes),
        state,
        bookingId: own?.id ?? null,
        recurring: own?.seriesId != null,
        waitlisted: waiting.has(startsAt.getTime()),
        spotsLeft: Math.max(0, rules.capacity - overlapping.length),
      });
    }
    days.push({
      ymd,
      short: DAY_SHORT[weekdayOf(ymd) - 1],
      day: dayNumber(ymd),
      isToday: ymd === today,
      freeCount: slots.filter((s) => s.state === "free").length,
      slots,
    });
  }

  const passLeft = pass ? Math.max(0, pass.totalSessions - pass.usedSessions) : null;

  return {
    rules,
    trainerName: trainer?.user.name ?? "Trenér",
    days,
    passLeft,
    upcoming: mine.map((b) => ({
      id: b.id,
      label: bookingLabel(b.startsAt),
      timeRange: rangeLabel(b.startsAt, b.endsAt),
      pending: b.status === "PENDING",
      recurring: b.seriesId !== null,
      freeCancelUntil: bookingLabel(freeCancelDeadline(b.startsAt, rules.cancelHours)),
      lateCancel: Date.now() > freeCancelDeadline(b.startsAt, rules.cancelHours).getTime(),
    })),
    series: series.map((s) => ({
      id: s.id,
      requested: s.status === "REQUESTED",
      label: `${capitalize(everyWeekdayLabel(s.weekday, s.intervalWeeks))} v ${minutesLabel(s.startMinute)}`,
    })),
  };
}

export type ClientCalendarData = Awaited<ReturnType<typeof getClientCalendar>>;

/** Příští trénink klienta pro domovskou obrazovku. */
export async function getClientNextBooking(clientId: string) {
  const booking = await db.booking.findFirst({
    where: { clientId, status: { in: HOLDING_STATUSES }, startsAt: { gt: new Date() } },
    orderBy: { startsAt: "asc" },
  });
  return booking ? { label: bookingLabel(booking.startsAt), pending: booking.status === "PENDING", recurring: booking.seriesId !== null } : null;
}
