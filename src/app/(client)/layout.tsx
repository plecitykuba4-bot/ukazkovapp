import { Home, Dumbbell, BarChart3, CreditCard, User, ShieldCheck } from "lucide-react";
import { requireClient } from "@/server/auth/guards";
import { AppNav } from "@/components/shared/app-nav";
import { AppHeader } from "@/components/shared/app-header";
import { getRvx, hasMod } from "@/server/rvx";

// Klient má pět položek. Pouze admin s vlastním klientským profilem dostane
// šestou položku Správa; běžný klient ji nikdy nevidí.
const NAV = [
  { href: "/dnes", label: "Domů", icon: <Home /> },
  { href: "/trenink", label: "Trénink", icon: <Dumbbell /> },
  { href: "/pokrok", label: "Pokrok", icon: <BarChart3 /> },
  { href: "/karta", label: "Karta", icon: <CreditCard /> },
  { href: "/profil", label: "Profil", icon: <User /> },
];

export default async function ClientLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const client = await requireClient();
  const rvx = await getRvx();
  const base = NAV.filter((i) => (i.href !== "/pokrok" || hasMod(rvx, "pokrok")) && (i.href !== "/karta" || hasMod(rvx, "karty")));

  // Veřejné demo neodesílá notifikace. Neprovádíme proto při každém
  // přechodu zbytečný databázový dotaz jen kvůli nulovému odznaku.
  const unread = 0;

  return (
    <div className="min-h-dvh md:pl-64">
      <AppNav
        items={client.role === "ADMIN" ? [...base, { href: "/sprava", label: "Správa", icon: <ShieldCheck /> }] : base}
      />
      <AppHeader
        name={client.name}
        brand={rvx?.name}
        profileHref="/profil"
        unreadCount={unread}
      />
      {/* Odsazení zdola, aby spodní navigace nepřekrývala obsah. */}
      <main className="px-3 py-3 pb-28 md:px-4 md:py-4 md:pb-10">{children}</main>
    </div>
  );
}
