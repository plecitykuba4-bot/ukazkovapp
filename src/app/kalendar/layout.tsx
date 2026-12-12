import { redirect } from "next/navigation";
import { getRvx, hasMod } from "@/server/rvx";
import { AppNav } from "@/components/shared/app-nav";
import { AppHeader } from "@/components/shared/app-header";
import { clientNav, trainerNav } from "@/components/shared/nav-items";
import { requireCalendarTrainer } from "@/server/calendar/access";
import { syncCalendar } from "@/server/calendar/service";

/**
 * Trenérský kalendář má vlastní rozvržení, protože do něj smí i admin
 * (přes svůj trenérský profil) — ten ale jinak používá klientské menu.
 */
export default async function CalendarLayout({ children }: { children: React.ReactNode }) {
  const user = await requireCalendarTrainer();
  const rvx = await getRvx();
  if (!hasMod(rvx, "terminy")) redirect("/");
  await syncCalendar(user.trainerId);
  // Ukázka neukazuje odznak oznámení (stejně jako ostatní obrazovky).
  const unread = 0;
  const admin = user.role === "ADMIN";

  return (
    <div className="min-h-dvh md:pl-64">
      <AppNav items={(admin ? clientNav({ calendar: true, admin: true }) : trainerNav(true)).filter((i) => (i.href !== "/analytika" && i.href !== "/pokrok" || hasMod(rvx, "pokrok")) && (i.href !== "/karty" && i.href !== "/karta" || hasMod(rvx, "karty")))} />
      <AppHeader name={user.role === "TRAINER" ? "Trenér" : user.name} brand={rvx?.name} profileHref={admin ? "/profil" : "/nastaveni"} unreadCount={unread} />
      <main className="px-3 py-3 pb-[calc(8.5rem+env(safe-area-inset-bottom))] md:px-4 md:py-4 md:pb-10">{children}</main>
    </div>
  );
}
