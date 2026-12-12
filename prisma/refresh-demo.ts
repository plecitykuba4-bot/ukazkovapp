/**
 * Ukázka musí vypadat živě a mít dost dat pro analytiku:
 *  1) každému seed klientovi doplní starší tréninky (kopie jeho vlastních, s mírně nižšími vahami),
 *     takže grafy pokroku mají 16 bodů místo 6;
 *  2) posune všechna seed data tak, aby poslední trénink byl včerejší
 *     (ať přehled neukazuje samé nuly, ani když se ukázka nasadila před měsíci).
 * Dotýká se jen účtů @example.com. Chyba nikdy neshodí build.
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

const databaseUrl = process.env.DATABASE_URL!;
const isSqlite = databaseUrl.startsWith("file:");
const db = new PrismaClient({
  adapter: isSqlite ? new PrismaBetterSqlite3({ url: databaseUrl }) : new PrismaPg({ connectionString: databaseUrl }),
});

const TARGET = 16;
const DAY = 86_400_000;
const round05 = (v: number) => Math.round(v * 2) / 2;

async function enrich() {
  const clients = await db.client.findMany({ where: { user: { email: { endsWith: "@example.com" } } }, select: { id: true } });
  let added = 0;
  for (const c of clients) {
    const done = await db.workout.findMany({
      where: { clientId: c.id, status: "COMPLETED" },
      orderBy: { startedAt: "desc" },
      include: { exercises: { include: { sets: true, targets: true } } },
    });
    if (done.length === 0 || done.length >= TARGET) continue;
    const oldest = done[done.length - 1].startedAt.getTime();
    for (let i = 1; i <= TARGET - done.length; i++) {
      const src = done[(i - 1) % done.length];
      const k = Math.max(0.6, 1 - 0.014 * i); // starší = lehčí, takže váhy v čase rostou
      const start = new Date(oldest - i * 3.5 * DAY);
      const shift = start.getTime() - src.startedAt.getTime();
      let volume = 0, sets = 0, reps = 0;
      const exercises = src.exercises.map((ex) => ({
        exerciseId: ex.exerciseId, sortOrder: ex.sortOrder, restSeconds: ex.restSeconds, tempo: ex.tempo, note: ex.note,
        targets: { create: ex.targets.map((t) => ({ setNumber: t.setNumber, reps: t.reps, targetWeight: t.targetWeight == null ? null : round05(t.targetWeight * k) })) },
        sets: { create: ex.sets.map((s) => {
          const w = round05(s.weightKg * k); volume += w * s.reps; sets++; reps += s.reps;
          return { setNumber: s.setNumber, weightKg: w, reps: s.reps, completedAt: new Date(s.completedAt.getTime() + shift), clientKey: `demo-${i}-${s.setNumber}` };
        }) },
      }));
      await db.workout.create({
        data: {
          clientId: c.id, templateId: src.templateId, name: src.name, status: "COMPLETED",
          startedAt: start, completedAt: src.completedAt ? new Date(src.completedAt.getTime() + shift) : null,
          durationSec: src.durationSec, totalVolumeKg: Math.round(volume), totalSets: sets, totalReps: reps,
          exercises: { create: exercises },
        },
      });
      added++;
    }
  }
  console.log(`⚡ Demo historie: doplněno ${added} tréninků.`);
}

async function freshen() {
  if (isSqlite) return;
  const newest = await db.workout.findFirst({
    where: { client: { user: { email: { endsWith: "@example.com" } } } },
    orderBy: { startedAt: "desc" }, select: { startedAt: true },
  });
  if (!newest) return;
  const days = Math.floor((Date.now() - newest.startedAt.getTime()) / DAY) - 1;
  if (days < 1) return;
  const iv = `$1::int * interval '1 day'`;
  await db.$executeRawUnsafe(`UPDATE "Workout" SET "startedAt" = "startedAt" + ${iv}, "completedAt" = "completedAt" + ${iv}`, days);
  await db.$executeRawUnsafe(`UPDATE "WorkoutSet" SET "completedAt" = "completedAt" + ${iv}`, days);
  await db.$executeRawUnsafe(`UPDATE "PersonalRecord" SET "achievedAt" = "achievedAt" + ${iv}`, days);
  await db.$executeRawUnsafe(`UPDATE "ProgressMetric" SET "recordedAt" = "recordedAt" + ${iv}`, days);
  console.log(`⚡ Demo data posunuta o ${days} dní.`);
}

async function main() {
  for (const step of [enrich, freshen]) {
    try { await step(); } catch (e) { console.error(`⚠️ ${step.name} selhal (build pokračuje):`, e); }
  }
}
main().finally(() => db.$disconnect());
