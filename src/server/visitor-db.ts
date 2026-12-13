import { Pool } from "pg";
import { SCHEMA_SQL } from "./schema-sql.generated";

/**
 * Vlastní kopie ukázkové databáze pro každého zájemce: schéma v_<id> v téže Postgres databázi,
 * vytvořené z migrací a naplněné daty ze šablony (schéma public). Vše v jedné transakci,
 * takže kopie je buď celá, nebo vůbec.
 */

export const VID_RE = /^[0-9a-f]{16}$/;
const TTL_DAYS = 3;

let admin: Pool | null = null;
let metaReady: Promise<void> | null = null;
const ready = new Map<string, Promise<void>>();

function pool() {
  admin ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 1, idleTimeoutMillis: 5000, connectionTimeoutMillis: 10000 });
  return admin;
}

async function ensureMeta() {
  metaReady ??= (async () => {
    const p = pool();
    await p.query("CREATE SCHEMA IF NOT EXISTS rvx");
    await p.query("CREATE TABLE IF NOT EXISTS rvx.tvisitors(vid text PRIMARY KEY, created timestamptz NOT NULL DEFAULT now(), last timestamptz NOT NULL DEFAULT now())");
  })();
  return metaReady;
}

const q = (s: string) => `"${s.replace(/"/g, '""')}"`;

async function dropOld(schemaNames: string[]) {
  const c = await pool().connect();
  try {
    for (const s of schemaNames) await c.query(`DROP SCHEMA IF EXISTS ${q(s)} CASCADE`);
  } finally {
    c.release();
  }
}

async function create(vid: string) {
  const schema = "v_" + vid;
  const c = await pool().connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [schema]);
    const ex = await c.query("SELECT 1 FROM information_schema.schemata WHERE schema_name=$1", [schema]);
    if (!ex.rowCount) {
      await c.query(`CREATE SCHEMA ${q(schema)}`);
      await c.query(`SET LOCAL search_path TO ${q(schema)}`);
      await c.query(SCHEMA_SQL);
      await c.query("SET LOCAL search_path TO public");

      const tables = (await c.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema=$1 AND table_type='BASE TABLE'", [schema],
      )).rows.map((r) => r.table_name as string);
      const srcTables = new Set((await c.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'",
      )).rows.map((r) => r.table_name as string));
      const deps = new Map<string, Set<string>>();
      const fk = await c.query(
        `SELECT cl.relname AS t, rf.relname AS ref FROM pg_constraint k
         JOIN pg_class cl ON cl.oid=k.conrelid JOIN pg_class rf ON rf.oid=k.confrelid
         JOIN pg_namespace n ON n.oid=cl.relnamespace WHERE k.contype='f' AND n.nspname=$1`, [schema]);
      for (const r of fk.rows) if (r.t !== r.ref) (deps.get(r.t) ?? deps.set(r.t, new Set()).get(r.t)!).add(r.ref);
      const cols = await c.query(
        `SELECT a.table_name, a.column_name, a.udt_name, a.data_type, a.ordinal_position,
                (SELECT t.typtype FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
                  WHERE n.nspname='public' AND t.typname=ltrim(b.udt_name,'_') LIMIT 1) AS src_kind
         FROM information_schema.columns a
         JOIN information_schema.columns b ON b.table_schema='public' AND b.table_name=a.table_name AND b.column_name=a.column_name
         WHERE a.table_schema=$1 ORDER BY a.table_name, a.ordinal_position`, [schema]);
      const byTable = new Map<string, typeof cols.rows>();
      for (const r of cols.rows) (byTable.get(r.table_name) ?? byTable.set(r.table_name, []).get(r.table_name)!).push(r);

      const done = new Set<string>();
      let left = tables.filter((t) => srcTables.has(t) && t !== "_prisma_migrations");
      while (left.length) {
        const next = left.filter((t) => [...(deps.get(t) ?? [])].every((d) => done.has(d) || !left.includes(d)));
        if (!next.length) throw new Error("cyklické závislosti tabulek: " + left.join(","));
        for (const t of next) {
          const cs = byTable.get(t) ?? [];
          const sel = cs.map((x) => {
            if (x.src_kind === "e") {
              const isArr = String(x.udt_name).startsWith("_");
              return isArr ? `${q(x.column_name)}::text[]::${q(schema)}.${q(String(x.udt_name).slice(1))}[]` : `${q(x.column_name)}::text::${q(schema)}.${q(x.udt_name)}`;
            }
            return q(x.column_name);
          });
          await c.query(`INSERT INTO ${q(schema)}.${q(t)} (${cs.map((x) => q(x.column_name)).join(",")}) SELECT ${sel.join(",")} FROM public.${q(t)}`);
          done.add(t);
        }
        left = left.filter((t) => !done.has(t));
      }
    }
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Zajistí existenci kopie zájemce (jednou za běh instance) a promaže staré kopie. */
export function ensureVisitorSchema(vid: string): Promise<void> {
  let p = ready.get(vid);
  if (!p) {
    p = (async () => {
      await ensureMeta();
      const known = await pool().query("SELECT 1 FROM rvx.tvisitors WHERE vid=$1", [vid]);
      if (!known.rowCount) {
        const old = await pool().query(`DELETE FROM rvx.tvisitors WHERE last < now() - interval '${TTL_DAYS} days' RETURNING vid`);
        await dropOld(old.rows.map((r) => "v_" + r.vid));
        await create(vid);
        await pool().query("INSERT INTO rvx.tvisitors(vid) VALUES($1) ON CONFLICT DO NOTHING", [vid]);
      } else {
        await create(vid); // schéma už existuje → jen rychlá kontrola; po smazání ho znovu vytvoří
        await pool().query("UPDATE rvx.tvisitors SET last=now() WHERE vid=$1", [vid]);
      }
    })().catch((e) => {
      ready.delete(vid);
      throw e;
    });
    ready.set(vid, p);
  }
  return p;
}
