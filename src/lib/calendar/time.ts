/**
 * Kalendář pracuje v českém čase bez ohledu na časové pásmo serveru.
 * Datum se mezi vrstvami předává jako řetězec `YYYY-MM-DD` (Ymd), čas dne
 * jako počet minut od půlnoci. Do databáze jde vždy skutečný okamžik (UTC).
 */

export const CALENDAR_TZ = "Europe/Prague";
export type Ymd = string;

export const DAY_SHORT = ["Po", "Út", "St", "Čt", "Pá", "So", "Ne"] as const;
export const DAY_LONG = ["pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota", "neděle"] as const;
const MONTH_GENITIVE = ["ledna", "února", "března", "dubna", "května", "června", "července", "srpna", "září", "října", "listopadu", "prosince"];

const partsFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: CALENDAR_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export type PragueParts = { ymd: Ymd; year: number; month: number; day: number; hour: number; minute: number; minutes: number; weekday: number };

/** Rozloží okamžik na datum a čas v Praze. */
export function pragueParts(date: Date): PragueParts {
  const map: Record<string, string> = {};
  for (const part of partsFormat.formatToParts(date)) map[part.type] = part.value;
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  const ymd = `${map.year}-${map.month}-${map.day}`;
  return { ymd, year, month, day, hour, minute, minutes: hour * 60 + minute, weekday: weekdayOf(ymd) };
}

function offsetMinutesAt(utcMs: number): number {
  const p = pragueParts(new Date(utcMs));
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return Math.round((asUtc - Math.floor(utcMs / 60_000) * 60_000) / 60_000);
}

/** Český den + minuty od půlnoci → okamžik. Správně i přes změnu času. */
export function pragueToUtc(ymd: Ymd, minutes: number): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let result = guess - offsetMinutesAt(guess) * 60_000;
  const corrected = guess - offsetMinutesAt(result) * 60_000;
  if (corrected !== result) result = corrected;
  return new Date(result);
}

export function isYmd(value: unknown): value is Ymd {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}

export function addDays(ymd: Ymd, days: number): Ymd {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function diffDays(from: Ymd, to: Ymd): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/** 1 = pondělí … 7 = neděle */
export function weekdayOf(ymd: Ymd): number {
  const day = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

export function mondayOf(ymd: Ymd): Ymd {
  return addDays(ymd, 1 - weekdayOf(ymd));
}

export function todayYmd(now = new Date()): Ymd {
  return pragueParts(now).ymd;
}

export function weekDays(monday: Ymd): Ymd[] {
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

/** `7:00`, `15:30` */
export function minutesLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}

export function timeLabel(date: Date): string {
  return minutesLabel(pragueParts(date).minutes);
}

export function dayNumber(ymd: Ymd): number {
  return Number(ymd.slice(8, 10));
}

/** `12. 11.` */
export function shortDate(ymd: Ymd): string {
  return `${dayNumber(ymd)}. ${Number(ymd.slice(5, 7))}.`;
}

/** `čtvrtek 12. 11.` */
export function dayLabel(ymd: Ymd): string {
  return `${DAY_LONG[weekdayOf(ymd) - 1]} ${shortDate(ymd)}`;
}

/** `2.–8. listopadu`, případně `30. 11.–6. 12.` přes hranici měsíce. */
export function weekRangeLabel(monday: Ymd): string {
  const sunday = addDays(monday, 6);
  const m1 = Number(monday.slice(5, 7));
  const m2 = Number(sunday.slice(5, 7));
  if (m1 === m2) return `${dayNumber(monday)}.–${dayNumber(sunday)}. ${MONTH_GENITIVE[m1 - 1]}`;
  return `${shortDate(monday)}–${shortDate(sunday)}`;
}

/** `Čt 12. 11. · 8:00` */
export function bookingLabel(date: Date): string {
  const p = pragueParts(date);
  return `${DAY_SHORT[p.weekday - 1]} ${shortDate(p.ymd)} · ${minutesLabel(p.minutes)}`;
}

export function capitalize(value: string): string {
  return value.charAt(0).toLocaleUpperCase("cs") + value.slice(1);
}

const EVERY = ["každé pondělí", "každé úterý", "každou středu", "každý čtvrtek", "každý pátek", "každou sobotu", "každou neděli"];
const EVERY_SECOND = ["každé druhé pondělí", "každé druhé úterý", "každou druhou středu", "každý druhý čtvrtek", "každý druhý pátek", "každou druhou sobotu", "každou druhou neděli"];

/** `každé úterý`, `každou druhou středu` */
export function everyWeekdayLabel(weekday: number, intervalWeeks = 1): string {
  return (intervalWeeks === 2 ? EVERY_SECOND : EVERY)[weekday - 1];
}
