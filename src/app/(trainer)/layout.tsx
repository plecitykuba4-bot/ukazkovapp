import {
  LayoutDashboard,
  Users,
  ListChecks,
  BarChart3,
  CreditCard,
} from "lucide-react";
import { requireTrainer } from "@/server/auth/guards";
import { AppNav } from "@/components/shared/app-nav";
import { AppHeader } from "@/components/shared/app-header";
import { getRvx, hasMod } from "@/server/rvx";

// Knihovna cviků zůstává dostupná při úpravě plánu; samostatná položka by
// na mobilu zbytečně rozdělovala trenérův hlavní pracovní tok.
const NAV = [
  { href: "/prehled", label: "Přehled", icon: <LayoutDashboard /> },
  { href: "/klienti", label: "Klienti", icon: <Users /> },
  { href: "/treninky", label: "Tréninky", icon: <ListChecks /> },
  { href: "/analytika", label: "Analytika", icon: <BarChart3 /> },
  { href: "/karty", label: "Karta", icon: <CreditCard /> },
];

export default async function TrainerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const trainer = await requireTrainer();
  const rvx = await getRvx();
  const items = NAV.filter((i) => (i.href !== "/analytika" || hasMod(rvx, "pokrok")) && (i.href !== "/karty" || hasMod(rvx, "karty")));

  // Veřejné demo neodesílá notifikace. Neprovádíme proto při každém
  // přechodu zbytečný databázový dotaz jen kvůli nulovému odznaku.
  const unread = 0;

  return (
    <div className="min-h-dvh md:pl-64">
      <AppNav items={items} />
      <AppHeader
        name={rvx ? rvx.name || "Vaše firma" : trainer.name}
        profileHref="/nastaveni"
        unreadCount={unread}
      />
      {/* Odsazení zdola, aby spodní navigace nepřekrývala obsah. */}
      <main className="px-3 py-3 pb-28 md:px-4 md:py-4 md:pb-10">{children}</main>
    </div>
  );
}
