import { db } from "@/server/db";
import { pragueParts, todayYmd } from "@/lib/calendar/time";
import { PassQuickBar } from "./pass-quick-bar";

/** Načte kartu klienta a vykreslí přilepený pruh „Kartička“. */
export async function ClientPassBar({ clientId }: { clientId: string }) {
  const pass = await db.trainingPass.findUnique({
    where: { clientId },
    select: {
      totalSessions: true,
      usedSessions: true,
      usage: { orderBy: { slot: "desc" }, take: 1, select: { usedAt: true } },
    },
  });
  const lastUsedAt = pass?.usage[0]?.usedAt ?? null;
  const usedToday = Boolean(lastUsedAt && pass!.usedSessions > 0 && pragueParts(lastUsedAt).ymd === todayYmd());
  return (
    <PassQuickBar
      clientId={clientId}
      total={pass?.totalSessions ?? 0}
      used={pass?.usedSessions ?? 0}
      usedToday={usedToday}
    />
  );
}
