"use client";

import Link from "@/components/ui/app-link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type NavItem = {
  href: string;
  label: string;
  icon: React.ReactNode;
};

/**
 * Spodní navigace na mobilu, boční na desktopu.
 * Každá položka má ikonu I text — samotná ikona je pro část uživatelů
 * nečitelná. Na mobilu má každá položka velký dotykový cíl, aby se
 * pohodlně trefila i v samostatně spuštěné PWA na iPhonu.
 */
export function AppNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    <nav
      aria-label="Hlavní navigace"
      className={cn(
        // telefon: plovoucí ovál nad spodním okrajem
        "pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
        // počítač: boční panel (`top` počítá z --app-top-offset, aby ho neuřízl pruh nad aplikací)
        "md:pointer-events-auto md:top-[var(--app-top-offset)] md:right-auto md:bottom-0 md:left-0 md:w-64 md:border-r md:border-primary/25 md:bg-background/95 md:px-0 md:pb-0 md:pt-6 md:backdrop-blur-xl",
      )}
    >
      <ul
        className={cn(
          "pointer-events-auto mx-auto flex max-w-md items-center gap-1 rounded-full border border-border bg-surface/90 p-1.5 shadow-[0_14px_36px_-10px_rgb(0_0_0/0.28)] backdrop-blur-xl",
          "md:max-w-none md:flex-col md:items-stretch md:gap-1 md:rounded-none md:border-0 md:bg-transparent md:px-3 md:py-0 md:shadow-none md:backdrop-blur-none",
        )}
      >
        {items.map((item) => {
          const active = isActive(item.href);
          return (
            <li key={item.href} className="min-w-0 flex-1 md:flex-none">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-full px-0 py-1.5 text-center text-[11px] font-semibold leading-none transition-colors",
                  "md:min-h-touch md:flex-row md:justify-start md:gap-3 md:rounded-[var(--radius-button)] md:px-4 md:text-base",
                  active
                    ? "bg-primary text-primary-foreground md:bg-primary/15 md:text-primary-strong"
                    : "text-muted-foreground hover:text-foreground md:hover:bg-surface-muted",
                )}
              >
                <span aria-hidden="true" className="[&_svg]:size-5">
                  {item.icon}
                </span>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
