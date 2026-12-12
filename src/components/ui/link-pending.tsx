"use client";

import { useEffect } from "react";
import { useLinkStatus } from "next/link";

/**
 * Dokud se po klepnutí na odkaz načítá další stránka, ukáže nahoře proužek
 * (styl `body[data-nav-pending]` v globals.css). Bez něj se při slabém
 * signálu po klepnutí dvě sekundy nic nedělo a appka působila zamrzle.
 * Proužek se kreslí na <body>, protože pevně umístěný prvek uvnitř
 * rozmazaného menu by se vztahoval k menu, ne k obrazovce.
 */
export function LinkPending() {
  const { pending } = useLinkStatus();
  useEffect(() => {
    if (!pending) return;
    document.body.dataset.navPending = "true";
    return () => {
      delete document.body.dataset.navPending;
    };
  }, [pending]);
  return null;
}
