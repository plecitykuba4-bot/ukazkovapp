import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

/**
 * Prisma 7 se připojuje přes driver adapter, ne přes URL ve schématu.
 * Produkce používá Vercel/Neon, lokální demo souborovou SQLite databázi.
 */

function createClient() {
  const url = process.env.DATABASE_URL;

  if (!url) {
    throw new Error(
      "Chybí proměnná prostředí DATABASE_URL. Zkopírujte .env.example do .env.",
    );
  }
  const adapter = url.startsWith("file:")
    ? new PrismaBetterSqlite3({ url })
    : // Ukázková databáze má málo spojení: každá instance si bere nejvýš dvě a nečinná hned pouští.
      new PrismaPg({ connectionString: url, max: 2, idleTimeoutMillis: 5000, connectionTimeoutMillis: 10000 });

  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

// V dev módu Next.js hot-reload opakovaně vyhodnocuje moduly. Bez cachování
// by vznikaly desítky připojení k databázi.
const globalForPrisma = globalThis as unknown as {
  prisma?: ReturnType<typeof createClient>;
};

export const db = globalForPrisma.prisma ?? createClient();

globalForPrisma.prisma = db;
