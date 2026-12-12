import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { demoSwitchRoleAction } from "@/server/actions/dev-switch";
import { ALL_MODS } from "@/server/rvx";

/**
 * Vstup z kvízu na rovenixa.com: /start?n=Název&c=%23hex&m=pokrok.karty&r=TRAINER
 * Uloží přizpůsobení do cookie a otevře demo (rovnou jako trenér, nebo klient).
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const color = /^#[0-9a-f]{6}$/i.test(q.get("c") || "") ? q.get("c")! : "";
  const mods = (q.get("m") ?? ALL_MODS.join(".")).split(".").filter((x) => (ALL_MODS as readonly string[]).includes(x));
  const value = encodeURIComponent(JSON.stringify({ n: (q.get("n") || "").slice(0, 60), c: color, m: mods }));
  (await cookies()).set("rvx", value, {
    path: "/", maxAge: 14 * 86400, sameSite: "none", secure: true, partitioned: true,
  });
  const role = q.get("r");
  if (role === "TRAINER" || role === "CLIENT") await demoSwitchRoleAction(role);
  redirect("/");
}
