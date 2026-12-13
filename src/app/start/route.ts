import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { demoSwitchRoleAction } from "@/server/actions/dev-switch";

/**
 * Vstup z rovenixa.com: /start?r=TRAINER (volitelně n=Název).
 * Ukázka je pro všechny stejná; barvu ani části odkaz neovlivní.
 * Každý zájemce dostane cookie rvxt a s ní vlastní kopii databáze (viz src/server/db.ts).
 * Cookie se musí nastavit dřív, než se přepne role, proto se při prvním vstupu přesměrujeme sami na sebe.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = url.searchParams;
  const jar = await cookies();
  const opts = { path: "/", maxAge: 3 * 86400, sameSite: "none" as const, secure: true, partitioned: true };

  const value = encodeURIComponent(JSON.stringify({ n: (q.get("n") || "").slice(0, 60) }));
  jar.set("rvx", value, { ...opts, maxAge: 14 * 86400 });

  if (!/^[0-9a-f]{16}$/.test(jar.get("rvxt")?.value ?? "") && q.get("k") !== "1") {
    jar.set("rvxt", randomBytes(8).toString("hex"), { ...opts, httpOnly: true });
    q.set("k", "1");
    redirect(`/start?${q.toString()}`);
  }

  const role = q.get("r");
  if (role === "TRAINER" || role === "CLIENT") await demoSwitchRoleAction(role);
  redirect("/");
}
