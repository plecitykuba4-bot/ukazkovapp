import { addDays, pragueToUtc, todayYmd, weekdayOf, type Ymd } from "./time";

/**
 * Čistá logika kalendáře bez databáze — dá se testovat a sdílí ji server
 * (kontrola před zápisem) i výpočet čtverečků pro obrazovky.
 *
 * Čtvereček = jedna celá hodina. Rezervace může trvat 30–120 minut; obsadí
 * každou hodinu, do které zasahuje.
 */

export type Range = { startMinute: number; endMinute: number };
export type BlockLike = { id: string; startsAt: Date; endsAt: Date; reason: string | null };
export type BookingLike = {
  id: string;
  clientId: string;
  startsAt: Date;
  endsAt: Date;
  status: string;
  seriesId: string | null;
};
export type ScheduleRules = {
  slotMinutes: number;
  capacity: number;
  bookingLeadHours: number;
  bookingHorizonDays: number;
  cancelHours: number;
  requireApproval: boolean;
};

export const DEFAULT_RULES: ScheduleRules = {
  slotMinutes: 60,
  capacity: 1,
  bookingLeadHours: 12,
  bookingHorizonDays: 7,
  cancelHours: 24,
  requireApproval: false,
};

/** Stavy rezervace, které drží místo v kalendáři. */
export const HOLDING_STATUSES = ["PENDING", "CONFIRMED"];

export function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

export function fitsInRanges(ranges: Range[], startMinute: number, endMinute: number): boolean {
  return ranges.some((range) => range.startMinute <= startMinute && endMinute <= range.endMinute);
}

export function rangesForWeekday<T extends Range & { weekday: number }>(ranges: T[], weekday: number): Range[] {
  return ranges
    .filter((range) => range.weekday === weekday)
    .sort((a, b) => a.startMinute - b.startMinute)
    .map(({ startMinute, endMinute }) => ({ startMinute, endMinute }));
}

export type HourCell = {
  ymd: Ymd;
  hour: number;
  startsAt: Date;
  endsAt: Date;
  /** Hodina zasahuje do pracovní doby. */
  inHours: boolean;
  /** Od začátku hodiny se vejde celý trénink do pracovní doby. */
  bookable: boolean;
  blocks: BlockLike[];
  bookings: BookingLike[];
  past: boolean;
};

export function buildDayCells(input: {
  ymd: Ymd;
  hours: number[];
  ranges: Range[];
  blocks: BlockLike[];
  bookings: BookingLike[];
  slotMinutes: number;
  now: Date;
}): HourCell[] {
  return input.hours.map((hour) => {
    const startsAt = pragueToUtc(input.ymd, hour * 60);
    const endsAt = pragueToUtc(input.ymd, hour * 60 + 60);
    const inHours = input.ranges.some((range) => range.startMinute < hour * 60 + 60 && hour * 60 < range.endMinute);
    return {
      ymd: input.ymd,
      hour,
      startsAt,
      endsAt,
      inHours,
      bookable: fitsInRanges(input.ranges, hour * 60, hour * 60 + input.slotMinutes),
      blocks: input.blocks.filter((block) => overlaps(block.startsAt, block.endsAt, startsAt, endsAt)),
      bookings: input.bookings.filter(
        (booking) => HOLDING_STATUSES.includes(booking.status) && overlaps(booking.startsAt, booking.endsAt, startsAt, endsAt),
      ),
      past: endsAt.getTime() <= input.now.getTime(),
    };
  });
}

/**
 * Které hodiny ukázat. Vychází z pracovní doby a z rezervací mimo ni,
 * aby trenér viděl i trénink, který si domluvil výjimečně večer.
 */
export function visibleHours(ranges: Range[], extraMinutes: { start: number; end: number }[] = []): number[] {
  const starts = [...ranges.map((r) => r.startMinute), ...extraMinutes.map((e) => e.start)];
  const ends = [...ranges.map((r) => r.endMinute), ...extraMinutes.map((e) => e.end)];
  if (starts.length === 0) return range(7, 20);
  const first = Math.max(0, Math.floor(Math.min(...starts) / 60));
  const last = Math.min(24, Math.ceil(Math.max(...ends) / 60));
  return range(first, Math.max(first + 1, last));
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from }, (_, index) => from + index);
}

export type BookingCheck = { ok: true; startsAt: Date; endsAt: Date } | { ok: false; reason: string };

/** Pravidla pro klienta, který se sám zapisuje. */
export function checkClientBooking(input: {
  ymd: Ymd;
  startMinute: number;
  rules: ScheduleRules;
  ranges: Range[];
  blocks: BlockLike[];
  bookings: BookingLike[];
  clientId: string;
  now: Date;
}): BookingCheck {
  const { rules, now } = input;
  const startsAt = pragueToUtc(input.ymd, input.startMinute);
  const endsAt = pragueToUtc(input.ymd, input.startMinute + rules.slotMinutes);
  if (startsAt.getTime() <= now.getTime()) return { ok: false, reason: "Tenhle čas už proběhl." };
  if (startsAt.getTime() - now.getTime() < rules.bookingLeadHours * 3_600_000) {
    return { ok: false, reason: `Zapsat se jde nejpozději ${rules.bookingLeadHours} h předem.` };
  }
  if (input.ymd > addDays(todayYmd(now), rules.bookingHorizonDays)) {
    return { ok: false, reason: `Termíny se otevírají ${rules.bookingHorizonDays} dní předem.` };
  }
  if (!fitsInRanges(input.ranges, input.startMinute, input.startMinute + rules.slotMinutes)) {
    return { ok: false, reason: "V tuhle dobu trenér netrénuje." };
  }
  if (input.blocks.some((block) => overlaps(block.startsAt, block.endsAt, startsAt, endsAt))) {
    return { ok: false, reason: "Trenér má v tuhle dobu zabráno." };
  }
  const holding = input.bookings.filter(
    (booking) => HOLDING_STATUSES.includes(booking.status) && overlaps(booking.startsAt, booking.endsAt, startsAt, endsAt),
  );
  if (holding.some((booking) => booking.clientId === input.clientId)) {
    return { ok: false, reason: "Na tuhle hodinu už jsi zapsaný." };
  }
  if (holding.length >= rules.capacity) return { ok: false, reason: "Tahle hodina je už obsazená." };
  return { ok: true, startsAt, endsAt };
}

/** Pravidla pro trenéra — smí i mimo pracovní dobu, ale ne přes kapacitu a blokaci. */
export function checkTrainerBooking(input: {
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  blocks: BlockLike[];
  bookings: BookingLike[];
  clientId: string;
  ignoreBookingIds?: string[];
}): { ok: true } | { ok: false; reason: string } {
  const block = input.blocks.find((item) => overlaps(item.startsAt, item.endsAt, input.startsAt, input.endsAt));
  if (block) return { ok: false, reason: `V tuhle dobu máte zabráno${block.reason ? ` (${block.reason})` : ""}.` };
  const holding = input.bookings.filter(
    (booking) =>
      !input.ignoreBookingIds?.includes(booking.id) &&
      HOLDING_STATUSES.includes(booking.status) &&
      overlaps(booking.startsAt, booking.endsAt, input.startsAt, input.endsAt),
  );
  if (holding.some((booking) => booking.clientId === input.clientId)) {
    return { ok: false, reason: "Tento klient už v tu dobu trénink má." };
  }
  if (holding.length >= input.capacity) return { ok: false, reason: "V tuhle dobu už je plno." };
  return { ok: true };
}

/** Do kdy jde rezervaci zrušit bez stržení vstupu. */
export function freeCancelDeadline(startsAt: Date, cancelHours: number): Date {
  return new Date(startsAt.getTime() - cancelHours * 3_600_000);
}

export function isLateCancel(startsAt: Date, cancelHours: number, now: Date): boolean {
  return now.getTime() > freeCancelDeadline(startsAt, cancelHours).getTime();
}

export function weekdayOfStart(ymd: Ymd): number {
  return weekdayOf(ymd);
}
