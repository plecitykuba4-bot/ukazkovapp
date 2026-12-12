/**
 * Ukázkové rezervace kalendáře.
 *
 *   npx tsx scripts/seed-calendar-demo.mts          lokální demo (jen DEMO_MODE=true),
 *                                                   prvního trenéra a jeho klienty
 *   npx tsx scripts/seed-calendar-demo.mts --admin  jen adminův trenérský profil — smí
 *                                                   i na ostrý server; založí pod adminem
 *                                                   8 vymyšlených klientů (e-mail
 *                                                   @kalendar-demo.invalid, náhodné heslo)
 *
 * Smaže dosavadní rezervace, pravidelné termíny, blokace a čekací listinu
 * trenéra a vytvoří plný kalendář: pravidelné klienty, jednorázové tréninky,
 * žádosti ke schválení, zubaře, školení a dovolenou. Pracovní dobu trenéra
 * nechá (jen když žádnou nemá, nastaví Po–Pá 7–12 a 15–19, So 8–11) a všechny
 * tréninky rozmístí do ní. Karty vstupů nemění.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "../src/server/db.ts";
import { addDays, mondayOf, pragueToUtc, todayYmd, weekdayOf } from "../src/lib/calendar/time.ts";
import { fitsInRanges, overlaps, rangesForWeekday } from "../src/lib/calendar/slots.ts";
import { seriesDates } from "../src/lib/calendar/recurrence.ts";

const adminMode = process.argv.includes("--admin");
const DEMO_NAMES = ["Eva Horáková", "Jan Doležal", "Jana Marešová", "Lukáš Beneš", "Martin Svoboda", "Petr Brabec", "Petr Novák", "Tomáš Dvořák"];

// Ostrý server běží také nad SQLite souborem — bez --admin rozhoduje DEMO_MODE, který má jen lokální demo.
if (!adminMode && process.env.DEMO_MODE !== "true") {
  console.error("Skript běží jen nad lokální demo databází (DEMO_MODE=true a LOCAL_DEMO_DATABASE=true), nebo s --admin.");
  process.exit(1);
}

const trainerUser = await db.user.findFirst({ where: { role: adminMode ? "ADMIN" : "TRAINER" }, include: { trainer: true } });
if (!trainerUser?.trainer) throw new Error(adminMode ? "Admin s trenérským profilem nenalezen." : "Trenér nenalezen.");
const trainerId = trainerUser.trainer.id;

if (adminMode) {
  // Vymyšlení klienti pod adminem. Nikdo se za ně nepřihlásí a trenér je nevidí.
  const existing = await db.client.findMany({ where: { trainerId }, include: { user: true } });
  for (const [index, name] of DEMO_NAMES.entries()) {
    if (existing.some((c) => c.user.name === name)) continue;
    const slug = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]+/g, ".");
    const user = await db.user.create({
      data: { email: `demo.${slug}@kalendar-demo.invalid`, name, role: "CLIENT", passwordHash: await bcrypt.hash(randomBytes(24).toString("hex"), 10) },
    });
    const client = await db.client.create({ data: { userId: user.id, trainerId, status: "ACTIVE" } });
    await db.trainingPass.create({ data: { clientId: client.id, totalSessions: 10, usedSessions: 2 + (index % 5), purchasedAt: new Date() } });
  }
}

const clients = (await db.client.findMany({ where: { trainerId, status: "ACTIVE" }, include: { user: true } })).filter((c) => !adminMode || c.userId !== trainerUser.id);
const byName = (name: string) => {
  const client = clients.find((c) => c.user.name === name);
  if (!client) throw new Error(`Klient ${name} nenalezen.`);
  return client;
};
const templateOf = async (clientId: string) => (await db.workoutTemplate.findFirst({ where: { clientId }, orderBy: { name: "asc" } }))?.id ?? null;

const now = new Date();
const today = todayYmd(now);
const monday = mondayOf(today);
const day = (weekOffset: number, weekday: number) => addDays(monday, weekOffset * 7 + weekday - 1);

await db.$transaction([
  db.waitlistEntry.deleteMany({ where: { trainerId } }),
  db.booking.deleteMany({ where: { trainerId } }),
  db.bookingSeries.deleteMany({ where: { trainerId } }),
  db.calendarBlock.deleteMany({ where: { trainerId } }),
  // Kalendářová upozornění jen tohoto trenéra a jeho klientů.
  db.notification.deleteMany({
    where: {
      userId: { in: [trainerUser.id, ...clients.map((c) => c.userId)] },
      type: { in: ["BOOKING_NEW", "BOOKING_REQUEST", "BOOKING_CHANGED", "BOOKING_CANCELLED", "BOOKING_REMINDER", "SLOT_FREED"] },
    },
  }),
]);

// Pracovní doba — stávající zůstává, jinak výchozí.
let ranges = await db.availabilityRange.findMany({ where: { trainerId } });
if (ranges.length === 0) {
  const defaults: { weekday: number; startMinute: number; endMinute: number }[] = [];
  for (let weekday = 1; weekday <= 5; weekday++) {
    defaults.push({ weekday, startMinute: 7 * 60, endMinute: 12 * 60 }, { weekday, startMinute: 15 * 60, endMinute: 19 * 60 });
  }
  defaults.push({ weekday: 6, startMinute: 8 * 60, endMinute: 11 * 60 });
  await db.availabilityRange.createMany({ data: defaults.map((r) => ({ ...r, trainerId })) });
  ranges = await db.availabilityRange.findMany({ where: { trainerId } });
}

// Hodina musí ležet v pracovní době a nesmí být obsazená. Když chtěná nejde,
// vezme se nejbližší volná v tentýž den; když žádná není, trénink se vynechá.
const used = new Set<string>();
const pickHour = (weekday: number, wanted: number, scope: string): number | null => {
  const dayRanges = rangesForWeekday(ranges, weekday);
  const candidates = Array.from({ length: 24 }, (_, h) => h)
    .filter((h) => fitsInRanges(dayRanges, h * 60, h * 60 + 60))
    .filter((h) => !used.has(`w${weekday}-${h}`) && !used.has(`${scope}-${h}`))
    .sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted));
  return candidates[0] ?? null;
};
await db.trainerSchedule.upsert({ where: { trainerId }, create: { trainerId }, update: {} });

// Blokace — zakládají se před pravidelnými termíny, aby je údržba vynechala.
const block = (ymd: string, from: number, toYmd: string, to: number, reason: string | null) =>
  db.calendarBlock.create({ data: { trainerId, startsAt: pragueToUtc(ymd, from * 60), endsAt: pragueToUtc(toYmd, to * 60), reason } });
// Hodinové blokace bez důvodu — trenér si hodinu jen označí jako obsazenou.
await block(day(1, 2), 10, day(1, 2), 11, null);
await block(day(2, 5), 12, day(2, 5), 14, null);
await block(day(1, 3), 11, day(1, 3), 12, null);
await block(day(4, 1), 0, day(4, 6), 0, "Dovolená");
const blockedHours = [[day(1, 2), 10], [day(2, 5), 12], [day(2, 5), 13], [day(1, 3), 11]] as const;
for (const [ymd, hour] of blockedHours) used.add(`${ymd}-${hour}`);

// Pravidelné termíny: [klient, den v týdnu, hodina, interval týdnů]
const recurring: [string, number, number, number][] = [
  ["Petr Brabec", 1, 7, 1],
  ["Petr Brabec", 3, 7, 1],
  ["Petr Brabec", 5, 7, 1],
  ["Eva Horáková", 1, 8, 1],
  ["Jana Marešová", 1, 10, 1],
  ["Martin Svoboda", 1, 16, 1],
  ["Petr Novák", 2, 8, 1],
  ["Tomáš Dvořák", 2, 9, 1],
  ["Lukáš Beneš", 2, 11, 1],
  ["Jan Doležal", 2, 17, 1],
  ["Martin Svoboda", 3, 17, 1],
  ["Tomáš Dvořák", 4, 8, 1],
  ["Jana Marešová", 4, 16, 2],
  ["Lukáš Beneš", 5, 17, 1],
  ["Eva Horáková", 3, 15, 1],
  ["Jan Doležal", 4, 18, 1],
  ["Eva Horáková", 4, 10, 1],
  ["Eva Horáková", 5, 9, 1],
  ["Jan Doležal", 1, 12, 1],
  ["Jana Marešová", 3, 10, 1],
  ["Lukáš Beneš", 3, 14, 1],
  ["Lukáš Beneš", 6, 9, 1],
  ["Martin Svoboda", 2, 7, 1],
  ["Martin Svoboda", 4, 12, 1],
  ["Petr Novák", 4, 14, 1],
  ["Petr Novák", 6, 8, 2],
  ["Tomáš Dvořák", 1, 13, 1],
  ["Tomáš Dvořák", 5, 6, 1],
];

let past = 0;
const horizon = addDays(today, 84);
const allBlocks = await db.calendarBlock.findMany({ where: { trainerId } });
for (const [name, weekday, wantedHour, interval] of recurring) {
  const client = byName(name);
  const hour = pickHour(weekday, wantedHour, `w${weekday}`);
  if (hour === null) continue;
  used.add(`w${weekday}-${hour}`);
  const startDate = day(0, weekday);
  const series = await db.bookingSeries.create({
    data: {
      trainerId,
      clientId: client.id,
      weekday,
      startMinute: hour * 60,
      durationMin: 60,
      intervalWeeks: interval,
      startDate,
      status: "ACTIVE",
      templateId: await templateOf(client.id),
      // Výskyty 12 týdnů dopředu vytvoří skript hned, dál je doplňuje aplikace.
      generatedUntil: horizon,
    },
  });
  for (const { ymd } of seriesDates({ startDate, intervalWeeks: interval, endDate: null, occurrences: null }, startDate, horizon)) {
    const startsAt = pragueToUtc(ymd, hour * 60);
    const endsAt = pragueToUtc(ymd, hour * 60 + 60);
    if (allBlocks.some((b) => overlaps(b.startsAt, b.endsAt, startsAt, endsAt))) continue;
    const done = endsAt <= now;
    await db.booking.create({
      data: { trainerId, clientId: client.id, seriesId: series.id, startsAt, endsAt, status: "CONFIRMED", attendance: done ? "ATTENDED" : null, templateId: series.templateId, createdBy: "TRAINER" },
    });
    if (ymd <= today) past++;
  }
}

// Jednorázové tréninky: [klient, týden, den, hodina, stav, kdo, docházka]
const singles: [string, number, number, number, string, string, string | null][] = [
  ["Jan Doležal", 0, 2, 15, "CONFIRMED", "CLIENT", "ATTENDED"],
  ["Eva Horáková", 0, 4, 15, "CONFIRMED", "CLIENT", "NO_SHOW"],
  ["Martin Svoboda", 0, 6, 9, "CONFIRMED", "CLIENT", null],
  ["Petr Brabec", 1, 1, 15, "CONFIRMED", "TRAINER", null],
  ["Jan Doležal", 1, 3, 9, "CONFIRMED", "CLIENT", null],
  ["Eva Horáková", 1, 4, 10, "CONFIRMED", "CLIENT", null],
  ["Jana Marešová", 1, 5, 15, "PENDING", "CLIENT", null],
  ["Tomáš Dvořák", 1, 6, 9, "CONFIRMED", "CLIENT", null],
  ["Petr Novák", 1, 6, 8, "PENDING", "CLIENT", null],
  ["Lukáš Beneš", 1, 1, 17, "CONFIRMED", "CLIENT", null],
  ["Martin Svoboda", 1, 5, 9, "CONFIRMED", "CLIENT", null],
  ["Petr Novák", 2, 3, 9, "CONFIRMED", "TRAINER", null],
  ["Eva Horáková", 2, 1, 18, "CONFIRMED", "CLIENT", null],
  ["Jan Doležal", 2, 4, 11, "CONFIRMED", "CLIENT", null],
];
for (const [name, week, weekday, wantedHour, status, createdBy, attendance] of singles) {
  const client = byName(name);
  const ymd = day(week, weekday);
  const hour = pickHour(weekday, wantedHour, ymd);
  if (hour === null) continue;
  used.add(`${ymd}-${hour}`);
  const startsAt = pragueToUtc(ymd, hour * 60);
  const endsAt = pragueToUtc(ymd, hour * 60 + 60);
  if (endsAt <= now && attendance === null) continue;
  if (startsAt <= now && status === "PENDING") continue;
  await db.booking.create({ data: { trainerId, clientId: client.id, startsAt, endsAt, status, attendance, createdBy } });
}

// Výplň: zhruba 60 % zbylých volných hodin na příští dva týdny obsadí
// jednorázové tréninky, aby kalendář vypadal jako u vytíženého trenéra.
const names = clients.map((c) => c.user.name).sort();
let seedValue = 7;
const random = () => {
  seedValue = (seedValue * 16807) % 2147483647;
  return seedValue / 2147483647;
};
let filled = 0;
for (let ymd = addDays(today, 1); ymd <= day(2, 7); ymd = addDays(ymd, 1)) {
  const weekday = weekdayOf(ymd);
  const dayRanges = rangesForWeekday(ranges, weekday);
  for (let hour = 0; hour < 24; hour++) {
    if (!fitsInRanges(dayRanges, hour * 60, hour * 60 + 60)) continue;
    if (used.has(`w${weekday}-${hour}`) || used.has(`${ymd}-${hour}`)) continue;
    if (random() > 0.6) continue;
    const client = byName(names[Math.floor(random() * names.length)]);
    used.add(`${ymd}-${hour}`);
    await db.booking.create({
      data: { trainerId, clientId: client.id, startsAt: pragueToUtc(ymd, hour * 60), endsAt: pragueToUtc(ymd, hour * 60 + 60), status: "CONFIRMED", createdBy: random() > 0.5 ? "CLIENT" : "TRAINER" },
    });
    filled++;
  }
}

// Žádost o pravidelný termín, čekací listina a pár oznámení pro trenéra.
const lukas = byName("Lukáš Beneš");
const lukasHour = pickHour(3, 8, day(1, 3));
if (lukasHour !== null) {
  used.add(`w3-${lukasHour}`);
  await db.bookingSeries.create({
    data: { trainerId, clientId: lukas.id, weekday: 3, startMinute: lukasHour * 60, durationMin: 60, intervalWeeks: 1, startDate: day(1, 3), status: "REQUESTED" },
  });
}
const eva = byName("Eva Horáková");
const fullHour = await db.booking.findFirst({
  where: { trainerId, status: "CONFIRMED", clientId: { not: eva.id }, startsAt: { gte: pragueToUtc(day(1, 3), 0), lt: pragueToUtc(day(1, 4), 0) } },
  orderBy: { startsAt: "asc" },
});
if (fullHour) await db.waitlistEntry.create({ data: { trainerId, clientId: eva.id, startsAt: fullHour.startsAt } });
const pendingJana = await db.booking.findFirst({ where: { trainerId, status: "PENDING" }, include: { client: { include: { user: true } } }, orderBy: { startsAt: "asc" } });
const label = (d: Date) => new Intl.DateTimeFormat("cs-CZ", { timeZone: "Europe/Prague", weekday: "short", day: "numeric", month: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
await db.notification.createMany({
  data: [
    ...(pendingJana ? [{ userId: trainerUser.id, type: "BOOKING_REQUEST", title: "Žádost o trénink", body: `${pendingJana.client.user.name}: ${label(pendingJana.startsAt)}.`, linkHref: "/kalendar" }] : []),
    ...(lukasHour !== null ? [{ userId: trainerUser.id, type: "BOOKING_REQUEST", title: "Žádost o pravidelný termín", body: `Lukáš Beneš chce každou středu v ${lukasHour}:00.`, linkHref: "/kalendar" }] : []),
  ],
});

console.log(`Hotovo: ${recurring.length} pravidelných termínů (${past} už tento týden), ${singles.length + filled} jednorázových, 4 blokace. Týden od ${monday}, dnes ${today} (${weekdayOf(today)}. den).`);
await db.$disconnect();
