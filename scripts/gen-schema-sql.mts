/**
 * Slepí všechny Postgres migrace do jednoho řetězce, ze kterého se při prvním vstupu zájemce
 * vytvoří jeho vlastní kopie databáze (schéma v_<id>). Spouští se před buildem.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const dir = path.join("prisma", "migrations-postgres");
const parts = readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort()
  .map((n) => `-- ${n}\n${readFileSync(path.join(dir, n, "migration.sql"), "utf8")}`);
writeFileSync(
  path.join("src", "server", "schema-sql.generated.ts"),
  `// Generováno scripts/gen-schema-sql.mts – needitovat.\nexport const SCHEMA_SQL = ${JSON.stringify(parts.join("\n"))};\n`,
);
console.log(`schema-sql: ${parts.length} migrací`);
