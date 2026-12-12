"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Kalendář se sám obnovuje, aby se obsazená hodina propsala ostatním:
 * každých 15 s, když je stránka vidět, a hned po návratu do aplikace.
 * Při otevřeném panelu (`paused`) se neobnovuje, aby nezmizel rozdělaný formulář.
 */
export function AutoRefresh({ paused = false, intervalMs = 15_000 }: { paused?: boolean; intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (paused) return;
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(tick, intervalMs);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [router, paused, intervalMs]);
  return null;
}
