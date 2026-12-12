import { requireTrainer } from "@/server/auth/guards";
import { AppNav } from "@/components/shared/app-nav";
import { AppHeader } from "@/components/shared/app-header";
import { getRvx, hasMod } from "@/server/rvx";
import { trainerNav } from "@/components/shared/nav-items";
import { calendarEnabledFor } from "@/server/calendar/access";
import { syncCalendar } from "@/server/calendar/service";

export default async function TrainerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const trainer = await requireTrainer();
  const rvx = await getRvx();
  const calendar = calendarEnabledFor(trainer.role) && hasMod(rvx, "terminy");
  // Doplní pravidelné termíny a uzavře proběhlé tréninky.
  if (calendar) await syncCalendar(trainer.trainerId);
  const items = trainerNav(calendar).filter((i) => (i.href !== "/analytika" || hasMod(rvx, "pokrok")) && (i.href !== "/karty" || hasMod(rvx, "karty")));

  // Veřejné demo neodesílá notifikace. Neprovádíme proto při každém
  // přechodu zbytečný databázový dotaz jen kvůli nulovému odznaku.
  const unread = 0;

  return (
    <div className="min-h-dvh md:pl-64">
      <AppNav items={items} />
      <AppHeader
        name={trainer.name}
        brand={rvx?.name}
        profileHref="/nastaveni"
        unreadCount={unread}
      />
      {/* Odsazení zdola, aby spodní navigace nepřekrývala obsah. */}
      <main className="px-3 py-3 pb-[calc(8.5rem+env(safe-area-inset-bottom))] md:px-4 md:py-4 md:pb-10">{children}</main>
    </div>
  );
}
