import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { demoSwitchRoleAction } from "@/server/actions/dev-switch";

/**
 * Vstup z rovenixa.com: /start?r=TRAINER (volitelně n=Název).
 * Ukázka je pro všechny stejná; barvu ani části odkaz neovlivní.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const value = encodeURIComponent(JSON.stringify({ n: (q.get("n") || "").slice(0, 60) }));
  (await cookies()).set("rvx", value, {
    path: "/", maxAge: 14 * 86400, sameSite: "none", secure: true, partitioned: true,
  });
  const role = q.get("r");
  if (role === "TRAINER" || role === "CLIENT") await demoSwitchRoleAction(role);
  redirect("/");
}
