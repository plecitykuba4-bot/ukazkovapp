import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { isDevSwitchEnabled } from "@/server/dev-switch";
import { DemoEntry } from "@/components/shared/demo-entry";

export const metadata = { title: "Přihlášení — Fitness trenér" };

export default async function LoginPage() {
  const user = await getSessionUser();
  if (user) {
    redirect(user.role === "ADMIN" ? "/dnes" : user.role === "TRAINER" ? "/prehled" : "/");
  }

  if (isDevSwitchEnabled()) return <DemoEntry />;

  return <DemoEntry />;
}
