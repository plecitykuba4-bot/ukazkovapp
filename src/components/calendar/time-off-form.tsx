"use client";

import { useState, useTransition } from "react";
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Chip, FieldLabel, Segmented, selectClass, timeOptions } from "@/components/calendar/controls";
import { addBlockAction, type CalendarResult } from "@/server/actions/calendar";

const QUICK = ["Dovolená", "Nemoc", "Zubař", "Lékař", "Osobní"];
const TIMES = timeOptions(5 * 60, 23 * 60, 15);

function addDay(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/**
 * Zadání volna: dovolená přes více dní, nebo pár hodin v jednom dni.
 * Když v té době už někdo trénuje, nejdřív se zeptá, jestli tréninky zrušit.
 */
export function TimeOffForm({ defaultDay, onDone }: { defaultDay: string; onDone: (result: CalendarResult) => void }) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague" }).format(new Date());
  const [allDay, setAllDay] = useState(true);
  const [from, setFrom] = useState(defaultDay < today ? today : defaultDay);
  const [to, setTo] = useState(defaultDay < today ? today : defaultDay);
  const [start, setStart] = useState(8 * 60);
  const [end, setEnd] = useState(9 * 60);
  const [reason, setReason] = useState("Dovolená");
  const [conflicts, setConflicts] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = (cancelOverlapping: boolean) =>
    startTransition(async () => {
      const result = await addBlockAction({
        ymd: from,
        startMinute: allDay ? 0 : start,
        endYmd: allDay ? addDay(to < from ? from : to) : from,
        endMinute: allDay ? 0 : end,
        reason: reason.trim() || null,
        cancelOverlapping,
      });
      if (result.ok) return onDone(result);
      setConflicts(result.conflicts ?? 0);
      setError(result.conflicts ? null : result.error);
    });

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {QUICK.map((q) => (
          <Chip
            key={q}
            active={reason === q}
            onClick={() => {
              setReason(q);
              // Zubař a lékař bývá na pár hodin, dovolená na celé dny.
              setAllDay(q === "Dovolená" || q === "Nemoc");
            }}
          >
            {q}
          </Chip>
        ))}
      </div>
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={80} className={cn(selectClass, "mt-2")} placeholder="Vlastní důvod" aria-label="Důvod" />

      <FieldLabel>Kdy</FieldLabel>
      <Segmented label="Rozsah" value={allDay ? "day" : "time"} onChange={(v) => setAllDay(v === "day")} options={[{ value: "day", label: "Celé dny" }, { value: "time", label: "Jen pár hodin" }]} />
      {allDay ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="text-xs font-bold text-muted-foreground">
            Od
            <input
              type="date"
              min={today}
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                if (to < e.target.value) setTo(e.target.value);
              }}
              className={cn(selectClass, "mt-1")}
            />
          </label>
          <label className="text-xs font-bold text-muted-foreground">
            Do (včetně)
            <input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} className={cn(selectClass, "mt-1")} />
          </label>
        </div>
      ) : (
        <div className="mt-2 flex flex-col gap-2">
          <input type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} className={selectClass} aria-label="Den" />
          <div className="flex items-center gap-2">
            <TimeSelect label="Od" value={start} onChange={setStart} />
            <span>–</span>
            <TimeSelect label="Do" value={end} onChange={setEnd} />
          </div>
        </div>
      )}

      {error && <p role="alert" className="mt-3 text-sm font-semibold text-danger">{error}</p>}

      <div className="sticky bottom-0 -mx-4 mt-4 border-t border-border bg-surface px-4 pt-3">
        {conflicts > 0 ? (
          <div className="rounded-[var(--radius-button)] bg-danger/10 p-3">
            <p className="text-sm font-semibold text-danger">
              V tu dobu {conflicts === 1 ? "má trénink 1 klient" : `mají trénink ${conflicts} klienti`}. Zrušit jim ho a dát vědět?
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button variant="danger" disabled={pending} onClick={() => submit(true)}>
                Zrušit a zabrat
              </Button>
              <Button variant="secondary" onClick={() => setConflicts(0)}>
                Nechat být
              </Button>
            </div>
          </div>
        ) : (
          <Button size="xl" disabled={pending} onClick={() => submit(false)}>
            <Lock aria-hidden="true" /> Zabrat čas
          </Button>
        )}
      </div>
    </div>
  );
}

function TimeSelect({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))} className={cn(selectClass, "flex-1 tabular-nums")}>
      {TIMES.map((t) => (
        <option key={t.value} value={t.value}>
          {t.label}
        </option>
      ))}
    </select>
  );
}
