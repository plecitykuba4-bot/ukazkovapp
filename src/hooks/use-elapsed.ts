"use client";

import { useEffect, useState } from "react";

/**
 * Uplynulé sekundy od `startedAt`.
 *
 * Čas se POKAŽDÉ dopočítává z absolutního `startedAt`, nikdy se nesčítají
 * tiky intervalu. Díky tomu ukazuje správnou hodnotu i po reloadu stránky,
 * po uspání telefonu nebo po přepnutí do jiné aplikace — což jsou přesně
 * situace, které při hodinovém tréninku ve fitku nastanou.
 */
export function useElapsedSeconds(startedAt: Date | string): number {
  const startMs =
    typeof startedAt === "string"
      ? new Date(startedAt).getTime()
      : startedAt.getTime();

  // Počáteční hodnota musí být na serveru i klientovi stejná (0) — jakmile
  // by initializer volal Date.now() i při SSR, server a klient by spočítaly
  // jiný uplynulý čas a React by nahlásil hydration mismatch. Skutečnou
  // hodnotu proto dopočítáme až v efektu, který běží jen na klientovi.
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const tick = () =>
      setElapsed(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));

    tick();
    const id = setInterval(tick, 1000);

    // Po návratu z pozadí prohlížeč intervaly škrtí — přepočítáme ihned.
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [startMs]);

  return elapsed;
}
