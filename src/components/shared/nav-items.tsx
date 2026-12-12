import { BarChart3, CalendarDays, CreditCard, Dumbbell, Home, LayoutDashboard, ListChecks, ShieldCheck, User, Users } from "lucide-react";
import type { NavItem } from "@/components/shared/app-nav";

// Knihovna cviků zůstává dostupná při úpravě plánu; samostatná položka by
// na mobilu zbytečně rozdělovala trenérův hlavní pracovní tok.
export function trainerNav(calendar: boolean): NavItem[] {
  return [
    { href: "/prehled", label: "Přehled", icon: <LayoutDashboard /> },
    ...(calendar ? [{ href: "/kalendar", label: "Kalendář", icon: <CalendarDays /> }] : []),
    { href: "/klienti", label: "Klienti", icon: <Users /> },
    { href: "/treninky", label: "Tréninky", icon: <ListChecks /> },
    { href: "/analytika", label: "Analytika", icon: <BarChart3 /> },
    { href: "/karty", label: "Karta", icon: <CreditCard /> },
  ];
}

// Pouze admin s vlastním klientským profilem dostane navíc položku Správa;
// běžný klient ji nikdy nevidí.
export function clientNav({ calendar, admin }: { calendar: boolean; admin: boolean }): NavItem[] {
  return [
    { href: "/dnes", label: "Domů", icon: <Home /> },
    ...(calendar ? [{ href: "/terminy", label: "Kalendář", icon: <CalendarDays /> }] : []),
    { href: "/trenink", label: "Trénink", icon: <Dumbbell /> },
    { href: "/pokrok", label: "Pokrok", icon: <BarChart3 /> },
    { href: "/karta", label: "Karta", icon: <CreditCard /> },
    { href: "/profil", label: "Profil", icon: <User /> },
    ...(admin ? [{ href: "/sprava", label: "Správa", icon: <ShieldCheck /> }] : []),
  ];
}
