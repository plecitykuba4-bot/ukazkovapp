import Link from "@/components/ui/app-link";
import { headers } from "next/headers";
import { ArrowLeft } from "lucide-react";
import { requireCalendarTrainer } from "@/server/calendar/access";
import { db } from "@/server/db";
import { getRules } from "@/server/calendar/service";
import { bookingLabel, pragueParts, minutesLabel } from "@/lib/calendar/time";
import { Button } from "@/components/ui/button";
import { CalendarSettings } from "./settings";
import { getOutsideHoursAction } from "@/server/actions/calendar";

export const metadata = { title: "Nastavení kalendáře — Fitness trenér" };

export default async function CalendarSettingsPage() {
  const trainer = await requireCalendarTrainer();
  const [ranges, rules, blocks, user, requestHeaders, outside] = await Promise.all([
    db.availabilityRange.findMany({ where: { trainerId: trainer.trainerId }, orderBy: [{ weekday: "asc" }, { startMinute: "asc" }] }),
    getRules(db, trainer.trainerId),
    db.calendarBlock.findMany({ where: { trainerId: trainer.trainerId, endsAt: { gt: new Date() } }, orderBy: { startsAt: "asc" }, take: 50 }),
    db.user.findUnique({ where: { id: trainer.id }, select: { calendarToken: true } }),
    headers(),
    getOutsideHoursAction(),
  ]);
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");

  return (
    <div className="mx-auto w-full max-w-2xl">
      <Button asChild variant="ghost" className="mb-2">
        <Link href="/kalendar">
          <ArrowLeft aria-hidden="true" /> Kalendář
        </Link>
      </Button>
      <span aria-hidden="true" className="mb-2 block h-1 w-12 rounded-full bg-primary" />
      <h1 className="text-3xl font-bold tracking-tight">Kdy trénuji</h1>
      <CalendarSettings
        ranges={ranges.map(({ weekday, startMinute, endMinute }) => ({ weekday, startMinute, endMinute }))}
        rules={rules}
        blocks={blocks.map((b) => {
          const s = pragueParts(b.startsAt);
          const e = pragueParts(b.endsAt);
          return {
            id: b.id,
            reason: b.reason,
            label: s.ymd === e.ymd ? `${bookingLabel(b.startsAt)}–${minutesLabel(e.minutes)}` : `${bookingLabel(b.startsAt)} – ${bookingLabel(b.endsAt)}`,
          };
        })}
        outside={outside}
        feedUrl={user?.calendarToken ? `${protocol}://${host}/api/kalendar/${user.calendarToken}` : null}
      />
    </div>
  );
}
