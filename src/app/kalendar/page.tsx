import { requireCalendarTrainer } from "@/server/calendar/access";
import { syncCalendar } from "@/server/calendar/service";
import { getTrainerCalendar } from "@/server/queries/calendar";
import { addDays, isYmd, mondayOf, todayYmd, weekRangeLabel } from "@/lib/calendar/time";
import { TrainerCalendar } from "./trainer-calendar";

export const metadata = { title: "Kalendář — Fitness trenér" };

export default async function TrainerCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ tyden?: string; den?: string; pohled?: string }>;
}) {
  const trainer = await requireCalendarTrainer();
  const params = await searchParams;
  const today = todayYmd();
  const day = isYmd(params.den) ? params.den : null;
  const monday = mondayOf(day ?? (isYmd(params.tyden) ? params.tyden : today));
  const view = params.pohled === "den" || (day && params.pohled !== "tyden") ? "day" : "week";

  await syncCalendar(trainer.trainerId);
  const data = await getTrainerCalendar(trainer.trainerId, monday);
  const selectedDay = day ?? (today >= monday && today <= addDays(monday, 6) ? today : monday);

  return (
    <TrainerCalendar
      data={data}
      view={view}
      monday={monday}
      selectedDay={selectedDay}
      today={today}
      weekLabel={weekRangeLabel(monday)}
      prevMonday={addDays(monday, -7)}
      nextMonday={addDays(monday, 7)}
    />
  );
}
