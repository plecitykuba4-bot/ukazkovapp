import { describe, expect, it } from "vitest";
import { addDays, mondayOf, pragueParts, pragueToUtc, weekRangeLabel, weekdayOf } from "@/lib/calendar/time";
import { buildDayCells, checkClientBooking, checkTrainerBooking, DEFAULT_RULES, visibleHours } from "@/lib/calendar/slots";
import { seriesDates } from "@/lib/calendar/recurrence";

const ranges = [{ startMinute: 7 * 60, endMinute: 12 * 60 }, { startMinute: 15 * 60, endMinute: 19 * 60 }];
const booking = (id: string, clientId: string, ymd: string, hour: number, status = "CONFIRMED") => ({
  id,
  clientId,
  startsAt: pragueToUtc(ymd, hour * 60),
  endsAt: pragueToUtc(ymd, hour * 60 + 60),
  status,
  seriesId: null,
});

describe("český čas", () => {
  it("převádí letní i zimní čas", () => {
    expect(pragueToUtc("2026-07-01", 8 * 60).toISOString()).toBe("2026-07-01T06:00:00.000Z");
    expect(pragueToUtc("2026-11-10", 8 * 60).toISOString()).toBe("2026-11-10T07:00:00.000Z");
  });
  it("zvládne den změny času", () => {
    expect(pragueToUtc("2026-10-25", 8 * 60).toISOString()).toBe("2026-10-25T07:00:00.000Z");
    expect(pragueToUtc("2026-03-29", 8 * 60).toISOString()).toBe("2026-03-29T06:00:00.000Z");
    expect(pragueParts(pragueToUtc("2026-10-25", 8 * 60)).minutes).toBe(480);
  });
  it("počítá dny v týdnu od pondělí", () => {
    expect(weekdayOf("2026-11-06")).toBe(5);
    expect(weekdayOf("2026-11-08")).toBe(7);
    expect(mondayOf("2026-11-08")).toBe("2026-11-02");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekRangeLabel("2026-11-02")).toBe("2.–8. listopadu");
    expect(weekRangeLabel("2026-11-30")).toBe("30. 11.–6. 12.");
  });
});

describe("čtverečky", () => {
  it("označí pracovní dobu, rezervace a minulost", () => {
    const cells = buildDayCells({
      ymd: "2026-11-10",
      hours: [6, 7, 11, 12, 15],
      ranges,
      blocks: [],
      bookings: [booking("a", "c1", "2026-11-10", 7), booking("x", "c2", "2026-11-10", 15, "CANCELLED")],
      slotMinutes: 60,
      now: pragueToUtc("2026-11-10", 7 * 60 + 30),
    });
    expect(cells.map((c) => c.inHours)).toEqual([false, true, true, false, true]);
    expect(cells[1].bookings).toHaveLength(1);
    expect(cells[4].bookings).toHaveLength(0);
    expect(cells[0].past).toBe(true);
    expect(cells[1].past).toBe(false);
  });
  it("devadesátiminutový trénink obsadí dvě hodiny", () => {
    const long = { ...booking("a", "c1", "2026-11-10", 8), endsAt: pragueToUtc("2026-11-10", 9 * 60 + 30) };
    const cells = buildDayCells({ ymd: "2026-11-10", hours: [8, 9, 10], ranges, blocks: [], bookings: [long], slotMinutes: 60, now: new Date(0) });
    expect(cells.map((c) => c.bookings.length)).toEqual([1, 1, 0]);
  });
  it("ukáže i rezervaci mimo pracovní dobu", () => {
    expect(visibleHours(ranges)).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(visibleHours(ranges, [{ start: 20 * 60, end: 21 * 60 }]).at(-1)).toBe(20);
    expect(visibleHours([])).toHaveLength(13);
  });
});

describe("pravidla rezervace klienta", () => {
  const now = pragueToUtc("2026-11-06", 10 * 60);
  const base = { rules: DEFAULT_RULES, ranges, blocks: [], bookings: [], clientId: "me", now };
  it("povolí volnou hodinu v pracovní době", () => {
    expect(checkClientBooking({ ...base, ymd: "2026-11-10", startMinute: 8 * 60 }).ok).toBe(true);
  });
  it("hlídá předstih, otevření termínů a pracovní dobu", () => {
    expect(checkClientBooking({ ...base, ymd: "2026-11-06", startMinute: 15 * 60 })).toMatchObject({ ok: false, reason: expect.stringContaining("12 h") });
    expect(checkClientBooking({ ...base, ymd: "2026-11-14", startMinute: 8 * 60 })).toMatchObject({ ok: false, reason: expect.stringContaining("7 dní") });
    expect(checkClientBooking({ ...base, ymd: "2026-11-10", startMinute: 12 * 60 }).ok).toBe(false);
    expect(checkClientBooking({ ...base, ymd: "2026-11-10", startMinute: 11 * 60 + 30 }).ok).toBe(false);
  });
  it("nepustí do obsazené nebo zablokované hodiny", () => {
    const taken = [booking("a", "other", "2026-11-10", 8)];
    expect(checkClientBooking({ ...base, bookings: taken, ymd: "2026-11-10", startMinute: 8 * 60 })).toMatchObject({ ok: false, reason: "Tahle hodina je už obsazená." });
    expect(checkClientBooking({ ...base, bookings: taken, rules: { ...DEFAULT_RULES, capacity: 2 }, ymd: "2026-11-10", startMinute: 8 * 60 }).ok).toBe(true);
    const blocks = [{ id: "b", startsAt: pragueToUtc("2026-11-10", 8 * 60), endsAt: pragueToUtc("2026-11-10", 9 * 60), reason: "Zubař" }];
    expect(checkClientBooking({ ...base, blocks, ymd: "2026-11-10", startMinute: 8 * 60 }).ok).toBe(false);
  });
  it("trenér smí mimo pracovní dobu, ale ne přes plno", () => {
    const startsAt = pragueToUtc("2026-11-10", 20 * 60);
    const endsAt = pragueToUtc("2026-11-10", 21 * 60);
    expect(checkTrainerBooking({ startsAt, endsAt, capacity: 1, blocks: [], bookings: [], clientId: "c" }).ok).toBe(true);
    expect(checkTrainerBooking({ startsAt, endsAt, capacity: 1, blocks: [], bookings: [booking("a", "x", "2026-11-10", 20)], clientId: "c" }).ok).toBe(false);
  });
});

describe("opakování", () => {
  it("každý týden bez konce", () => {
    const dates = seriesDates({ startDate: "2026-11-03", intervalWeeks: 1, endDate: null, occurrences: null }, "2026-11-01", "2026-11-30");
    expect(dates.map((d) => d.ymd)).toEqual(["2026-11-03", "2026-11-10", "2026-11-17", "2026-11-24"]);
  });
  it("po dvou týdnech, do data a s počtem", () => {
    expect(seriesDates({ startDate: "2026-11-03", intervalWeeks: 2, endDate: "2026-12-01", occurrences: null }, "2026-11-01", "2027-01-01").map((d) => d.ymd)).toEqual(["2026-11-03", "2026-11-17", "2026-12-01"]);
    expect(seriesDates({ startDate: "2026-11-03", intervalWeeks: 1, endDate: null, occurrences: 3 }, "2026-11-10", "2027-01-01").map((d) => d.index)).toEqual([1, 2]);
  });
});
