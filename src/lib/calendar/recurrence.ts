import { addDays, diffDays, type Ymd } from "./time";

export type SeriesLike = {
  startDate: Ymd;
  intervalWeeks: number;
  endDate: Ymd | null;
  occurrences: number | null;
};

/**
 * Výskyty pravidelného termínu od `from` do `until` (obojí včetně).
 * Vrací pořadové číslo výskytu, aby šel hlídat limit „N×“.
 */
export function seriesDates(series: SeriesLike, from: Ymd, until: Ymd): { ymd: Ymd; index: number }[] {
  const step = 7 * Math.max(1, series.intervalWeeks);
  const result: { ymd: Ymd; index: number }[] = [];
  const firstIndex = Math.max(0, Math.ceil(diffDays(series.startDate, from) / step));
  for (let index = firstIndex; index < firstIndex + 400; index++) {
    if (series.occurrences !== null && index >= series.occurrences) break;
    const ymd = addDays(series.startDate, index * step);
    if (ymd > until) break;
    if (series.endDate && ymd > series.endDate) break;
    if (ymd >= from) result.push({ ymd, index });
  }
  return result;
}

/** První datum v daný den v týdnu, které není dřív než `from`. */
export function firstWeekdayOnOrAfter(from: Ymd, weekday: number, fromWeekday: number): Ymd {
  return addDays(from, (weekday - fromWeekday + 7) % 7);
}
