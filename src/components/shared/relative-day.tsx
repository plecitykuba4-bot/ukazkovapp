"use client";

import { useEffect, useState } from "react";
import { formatDate, formatRelativeDay } from "@/lib/format";

/**
 * Zobrazí datum jako „před 3 dny" — ale ne hned. `formatRelativeDay` uvnitř
 * volá `new Date()` (aktuální čas), a to je na serveru i klientovi jiná
 * hodnota. V klientské komponentě, kterou React hydratuje, by to způsobilo
 * hydration mismatch (server i klient musí při prvním vykreslení vrátit
 * identický text).
 *
 * Řešení: první vykreslení na serveru i klientovi ukáže stejné, neměnné
 * datum (`formatDate`, bez závislosti na „teď"). Až po připojení na klienta
 * se v efektu přepočítá na „před N dny" — to už žádnou hydrataci neřeší.
 */
export function RelativeDay({ date }: { date: string | Date }) {
  const [text, setText] = useState(() => formatDate(date));

  useEffect(() => {
    const update = () => setText(formatRelativeDay(date));
    update();
  }, [date]);

  return <>{text}</>;
}
