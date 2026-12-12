import { requireClient } from "@/server/auth/guards";
import { AppNav } from "@/components/shared/app-nav";
import { AppHeader } from "@/components/shared/app-header";
import { getRvx, hasMod } from "@/server/rvx";
import { db } from "@/server/db";
import { clientNav } from "@/components/shared/nav-items";
import { calendarEnabledFor } from "@/server/calendar/access";
import { syncCalendar } from "@/server/calendar/service";

export default async function ClientLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const client = await requireClient();
  const rvx = await getRvx();
  const calendar = calendarEnabledFor(client.role) && hasMod(rvx, "terminy");
  if (calendar) {
    const clientRow = await db.client.findUnique({ where: { id: client.clientId }, select: { trainerId: true } });
    if (clientRow) await syncCalendar(clientRow.trainerId);
  }

  // Veřejné demo neodesílá notifikace. Neprovádíme proto při každém
  // přechodu zbytečný databázový dotaz jen kvůli nulovému odznaku.
  const unread = 0;

  return (
    <div className="min-h-dvh md:pl-64">
      <AppNav
        items={clientNav({ calendar, admin: client.role === "ADMIN" }).filter((i) => (i.href !== "/pokrok" || hasMod(rvx, "pokrok")) && (i.href !== "/karta" || hasMod(rvx, "karty")))}
      />
      <AppHeader
        name={client.name}
        brand={rvx?.name}
        profileHref="/profil"
        unreadCount={unread}
      />
      {/* Odsazení zdola, aby spodní navigace nepřekrývala obsah. */}
      <main className="px-3 py-3 pb-[calc(8.5rem+env(safe-area-inset-bottom))] md:px-4 md:py-4 md:pb-10">{children}</main>
    </div>
  );
}
