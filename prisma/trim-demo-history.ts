/**
 * Veřejná ukázka nepotřebuje měsíce umělé historie. Menší databáze znamená
 * rychlejší přehledy na bezplatné Vercel databázi. Dotýká se výhradně seed
 * účtů @example.com; návštěvníkům vytvořená data nikdy nemaže.
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

const databaseUrl = process.env.DATABASE_URL!;
const db = new PrismaClient({
  adapter: databaseUrl.startsWith("file:")
    ? new PrismaBetterSqlite3({ url: databaseUrl })
    : new PrismaPg({ connectionString: databaseUrl }),
});

const KEEP_COMPLETED_WORKOUTS = 6;

async function main() {
  const clients = await db.client.findMany({
    where: { user: { email: { endsWith: "@example.com" } } },
    select: { id: true },
  });

  let removed = 0;
  for (const client of clients) {
    const history = await db.workout.findMany({
      where: { clientId: client.id, status: "COMPLETED" },
      orderBy: { startedAt: "desc" },
      select: { id: true },
      skip: KEEP_COMPLETED_WORKOUTS,
    });
    if (history.length === 0) continue;
    const result = await db.workout.deleteMany({ where: { id: { in: history.map((workout) => workout.id) } } });
    removed += result.count;
  }
  console.log(`⚡ Ukázková historie optimalizována: odstraněno ${removed} starších tréninků.`);
}

main()
  .catch((error) => {
    console.error("❌ Úprava demo historie selhala:", error);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
