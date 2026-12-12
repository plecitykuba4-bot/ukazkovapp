import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { DemoEntry } from "@/components/shared/demo-entry";
import { getRvx } from "@/server/rvx";

export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) return <DemoEntry brand={(await getRvx())?.name || undefined} />;
  if (user.role === "ADMIN") redirect("/dnes");
  if (user.role === "TRAINER") redirect("/prehled");
  redirect("/dnes");
}
