import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { VID_RE, ensureVisitorSchema } from "./visitor-db";

/**
 * Prisma 7 se připojuje přes driver adapter, ne přes URL ve schématu.
 * Produkce používá Vercel/Neon, lokální demo souborovou SQLite databázi.
 *
 * Ukázka na Vercelu: každý zájemce (cookie rvxt) pracuje ve své kopii databáze (schéma v_<id>),
 * ostatní návštěvníci jeho změny nevidí. Bez cookie se používá šablona (schéma public).
 */

const LOG = process.env.NODE_ENV === "development" ? (["warn", "error"] as const) : (["error"] as const);

function createClient(schema?: string) {
  const url = process.env.DATABASE_URL;

  if (!url) {
    throw new Error(
      "Chybí proměnná prostředí DATABASE_URL. Zkopírujte .env.example do .env.",
    );
  }
  const adapter = url.startsWith("file:")
    ? new PrismaBetterSqlite3({ url })
    : // Ukázková databáze má málo spojení: každá instance si bere nejvýš dvě a nečinná hned pouští.
      new PrismaPg(
        { connectionString: url, max: schema ? 1 : 2, idleTimeoutMillis: 5000, connectionTimeoutMillis: 10000 },
        schema ? { schema } : undefined,
      );

  return new PrismaClient({ adapter, log: [...LOG] });
}

// V dev módu Next.js hot-reload opakovaně vyhodnocuje moduly. Bez cachování
// by vznikaly desítky připojení k databázi.
const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaVisitors?: Map<string, PrismaClient>;
};

const baseClient: PrismaClient = globalForPrisma.prisma ?? createClient();
globalForPrisma.prisma = baseClient;

const perVisitor =
  (!!process.env.VERCEL || process.env.PER_VISITOR_DB === "true") &&
  !(process.env.DATABASE_URL ?? "").startsWith("file:");
const visitors = (globalForPrisma.prismaVisitors ??= new Map());

async function visitorId(): Promise<string | null> {
  try {
    const { cookies } = await import("next/headers");
    const v = (await cookies()).get("rvxt")?.value ?? "";
    return VID_RE.test(v) ? v : null;
  } catch {
    return null; // mimo požadavek (build, skripty)
  }
}

async function clientFor(): Promise<PrismaClient> {
  if (!perVisitor) return baseClient;
  const vid = await visitorId();
  if (!vid) return baseClient;
  await ensureVisitorSchema(vid);
  let c = visitors.get(vid);
  if (!c) {
    c = createClient("v_" + vid);
    visitors.set(vid, c);
    while (visitors.size > 6) {
      const [k, o] = visitors.entries().next().value!;
      visitors.delete(k);
      void o.$disconnect().catch(() => {});
    }
  }
  return c;
}

type Op = { model: string; method: string; args: unknown[] };

/** Odložený dotaz: spustí se až při await a vždy na klientovi aktuálního zájemce. */
function lazy(op: Op, then?: (p: any) => any): any {
  const run = async () => {
    const c: any = await clientFor();
    const p = c[op.model][op.method](...op.args);
    return then ? then(p) : p;
  };
  return new Proxy(
    { op },
    {
      get(target, prop) {
        if (prop === "__op") return target.op;
        if (prop === "then") return (res: any, rej: any) => run().then(res, rej);
        if (prop === "catch") return (rej: any) => run().catch(rej);
        if (prop === "finally") return (f: any) => run().finally(f);
        if (typeof prop === "symbol") return undefined;
        // fluent API Prismy (např. findUnique().relace())
        return (...a: unknown[]) => lazy(op, (p) => p[prop](...a));
      },
    },
  );
}

const facade: any = new Proxy(
  {},
  {
    get(_t, prop: string) {
      if (typeof prop !== "string") return undefined;
      if (prop === "$transaction") {
        return async (arg: any, ...rest: any[]) => {
          const c: any = await clientFor();
          if (Array.isArray(arg)) {
            return c.$transaction(
              arg.map((x) => (x && x.__op ? c[x.__op.model][x.__op.method](...x.__op.args) : x)),
              ...rest,
            );
          }
          return c.$transaction(arg, ...rest);
        };
      }
      if (prop.startsWith("$")) {
        return async (...a: unknown[]) => ((await clientFor()) as any)[prop](...a);
      }
      return new Proxy(
        {},
        {
          get(_m, method: string) {
            if (typeof method !== "string") return undefined;
            return (...args: unknown[]) => lazy({ model: prop, method, args });
          },
        },
      );
    },
  },
);

export const db = facade as PrismaClient;
