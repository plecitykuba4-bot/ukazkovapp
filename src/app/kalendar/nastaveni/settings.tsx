"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Copy, Link2, Loader2, Plus, Trash2, TreePalm, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BottomSheet } from "@/components/calendar/bottom-sheet";
import { Switch, selectClass, timeOptions } from "@/components/calendar/controls";
import { TimeOffForm } from "@/components/calendar/time-off-form";
import { DAY_LONG, DAY_SHORT } from "@/lib/calendar/time";
import {
  cancelOutsideHoursAction,
  regenerateCalendarLinkAction,
  removeBlockAction,
  saveCalendarRulesAction,
  saveWorkingHoursAction,
  type CalendarResult,
} from "@/server/actions/calendar";

type Range = { weekday: number; startMinute: number; endMinute: number };
type Rules = {
  slotMinutes: number;
  capacity: number;
  bookingLeadHours: number;
  bookingHorizonDays: number;
  cancelHours: number;
  requireApproval: boolean;
  autoDeductPass: boolean;
};
type SaveState = { kind: "idle" | "saving" | "saved" | "error"; message?: string; result?: CalendarResult };
type Outside = { key: string; clientName: string; label: string; count: number };

const TIMES = timeOptions(5 * 60, 23 * 60, 15);
const compactSelect = "min-h-10 rounded-[var(--radius-button)] border border-border bg-surface px-2 text-sm font-semibold tabular-nums focus:border-primary! focus:outline-none";

/**
 * Změny se ukládají samy chvilku po poslední úpravě — trenér nemusí hledat
 * tlačítko Uložit a nic se neztratí, když stránku opustí.
 */
function useAutoSave<T>(value: T, save: (value: T) => Promise<CalendarResult>): SaveState {
  const [state, setState] = useState<SaveState>({ kind: "idle" });
  // Ukládá se jen skutečná změna oproti poslednímu uloženému stavu.
  const saved = useRef(JSON.stringify(value));
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    const serialized = JSON.stringify(value);
    if (serialized === saved.current) return;
    setState({ kind: "saving" });
    const timer = window.setTimeout(async () => {
      const result = await saveRef.current(value);
      if (result.ok) saved.current = serialized;
      setState(result.ok ? { kind: "saved", result } : { kind: "error", message: result.error });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [value]);
  return state;
}

function SaveBadge({ state }: { state: SaveState }) {
  if (state.kind === "idle") return null;
  if (state.kind === "saving")
    return (
      <span className="inline-flex items-center gap-1 text-xs font-bold text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Ukládám
      </span>
    );
  if (state.kind === "saved")
    return (
      <span role="status" className="inline-flex items-center gap-1 text-xs font-bold text-primary-strong">
        <Check className="size-3.5" aria-hidden="true" /> Uloženo
      </span>
    );
  return (
    <span role="alert" className="text-xs font-bold text-danger">
      {state.message}
    </span>
  );
}

export function CalendarSettings({
  ranges,
  rules,
  blocks,
  feedUrl,
  outside,
}: {
  ranges: Range[];
  rules: Rules;
  blocks: { id: string; reason: string | null; label: string }[];
  feedUrl: string | null;
  outside: Outside[];
}) {
  return (
    <div className="flex flex-col gap-4 pt-4">
      <WorkingHours initial={ranges} initialOutside={outside} />
      <TimeOff blocks={blocks} />
      <RulesCard initial={rules} />
      <PhoneLink url={feedUrl} />
    </div>
  );
}

// ----------------------------------------------------------- pracovní doba

function WorkingHours({ initial, initialOutside }: { initial: Range[]; initialOutside: Outside[] }) {
  const [days, setDays] = useState(() =>
    Array.from({ length: 7 }, (_, index) => initial.filter((r) => r.weekday === index + 1).map((r) => ({ start: r.startMinute, end: r.endMinute }))),
  );
  const state = useAutoSave(days, (value) =>
    saveWorkingHoursAction(value.flatMap((list, index) => list.map((r) => ({ weekday: index + 1, startMinute: r.start, endMinute: r.end })))),
  );

  const update = (day: number, next: { start: number; end: number }[]) => setDays((all) => all.map((d, i) => (i === day ? next : d)));
  const latest = state.result?.ok ? state.result.outside : undefined;
  const outside = latest ?? initialOutside;

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Pracovní doba</h2>
        <SaveBadge state={state} />
      </div>
      <ul className="mt-2 flex flex-col divide-y divide-border">
        {days.map((list, index) => {
          const working = list.length > 0;
          return (
            <li key={index} className="flex items-start gap-3 py-2.5">
              <div className="flex h-10 items-center gap-3">
                <Switch checked={working} label={`Trénuji – ${DAY_LONG[index]}`} onChange={(on) => update(index, on ? [{ start: 7 * 60, end: 19 * 60 }] : [])} />
                <span className="w-6 text-base font-bold">{DAY_SHORT[index]}</span>
              </div>
              {working ? (
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  {list.map((range, rangeIndex) => (
                    <div key={rangeIndex} className="flex items-center gap-1.5">
                      <TimeSelect label={`${DAY_LONG[index]} od`} value={range.start} onChange={(v) => update(index, list.map((r, i) => (i === rangeIndex ? { ...r, start: v } : r)))} />
                      <span className="text-muted-foreground">–</span>
                      <TimeSelect label={`${DAY_LONG[index]} do`} value={range.end} onChange={(v) => update(index, list.map((r, i) => (i === rangeIndex ? { ...r, end: v } : r)))} />
                      {list.length > 1 ? (
                        <button
                          type="button"
                          aria-label="Odebrat čas"
                          onClick={() => update(index, list.filter((_, i) => i !== rangeIndex))}
                          className="flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-button)] text-muted-foreground hover:bg-surface-muted"
                        >
                          <X className="size-4" aria-hidden="true" />
                        </button>
                      ) : (
                        list.length < 3 && (
                          <button
                            type="button"
                            aria-label={`Přidat další čas – ${DAY_LONG[index]}`}
                            title="Přidat další čas (pauza uprostřed dne)"
                            onClick={() => {
                              const last = list[list.length - 1];
                              const start = Math.min(22 * 60, last.end + 60);
                              update(index, [...list, { start, end: Math.min(23 * 60, start + 3 * 60) }]);
                            }}
                            className="flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-button)] text-primary-strong hover:bg-surface-muted"
                          >
                            <Plus className="size-4" aria-hidden="true" />
                          </button>
                        )
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <span className="flex h-10 items-center text-sm text-muted-foreground">Netrénuji</span>
              )}
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="mt-1 text-sm font-bold text-muted-foreground underline"
        onClick={() => setDays((all) => all.map((d, i) => (i < 5 ? all[0].map((r) => ({ ...r })) : d)))}
      >
        Pondělí zkopírovat na celý pracovní týden
      </button>
      <OutsideWarning key={outside.map((o) => o.key).join()} items={outside} />
    </Card>
  );
}

/** Kdo po změně pracovní doby trénuje mimo ni — a co s tím. */
function OutsideWarning({ items }: { items: Outside[] }) {
  const router = useRouter();
  const [dismissed, setDismissed] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (done) return <p role="status" className="mt-3 text-sm font-semibold text-primary-strong">{done}</p>;
  if (items.length === 0 || dismissed) return null;
  const total = items.reduce((sum, i) => sum + i.count, 0);
  return (
    <div className="mt-3 rounded-[var(--radius-button)] border border-warning/60! bg-warning/10 p-3">
      <p className="text-sm font-bold">Mimo pracovní dobu {total === 1 ? "zůstal 1 trénink" : `zůstává ${total} tréninků`}:</p>
      <ul className="mt-1.5 flex flex-col gap-0.5 text-sm">
        {items.map((i) => (
          <li key={i.key}>
            <span className="font-semibold">{i.clientName}</span> – {i.label}
          </li>
        ))}
      </ul>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button
          variant="danger"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const r = await cancelOutsideHoursAction();
              setDone(r.ok ? r.message ?? "Hotovo." : r.error);
              router.refresh();
            })
          }
        >
          Zrušit a dát vědět
        </Button>
        <Button variant="secondary" onClick={() => setDismissed(true)}>
          Nechat jako výjimku
        </Button>
      </div>
    </div>
  );
}

function TimeSelect({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))} className={cn(compactSelect, "min-w-0 flex-1")}>
      {TIMES.map((t) => (
        <option key={t.value} value={t.value}>
          {t.label}
        </option>
      ))}
    </select>
  );
}

// ------------------------------------------------------------------ volno

function TimeOff({ blocks }: { blocks: { id: string; reason: string | null; label: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague" }).format(new Date());

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Volno</h2>
        <Button size="default" variant="secondary" onClick={() => { setMessage(null); setOpen(true); }}>
          <TreePalm aria-hidden="true" /> Přidat volno
        </Button>
      </div>
      {message && <p role="status" className="mt-2 text-sm font-semibold text-primary-strong">{message}</p>}
      {blocks.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">Nic naplánovaného.</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {blocks.map((b) => (
            <li key={b.id} className="flex items-center gap-3 rounded-[var(--radius-button)] border border-border px-3 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{b.reason || "Zabráno"}</span>
                <span className="block text-sm text-muted-foreground">{b.label}</span>
              </span>
              <button
                type="button"
                aria-label={`Smazat ${b.reason ?? "volno"}`}
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const r = await removeBlockAction(b.id);
                    setMessage(r.ok ? r.message ?? null : r.error);
                    router.refresh();
                  })
                }
                className="flex size-10 items-center justify-center rounded-[var(--radius-button)] text-muted-foreground hover:bg-surface-muted"
              >
                <Trash2 className="size-5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <BottomSheet open={open} onOpenChange={setOpen} title="Volno" description="Dovolená, nemoc, zubař — v tu dobu se nikdo nezapíše.">
        {open && (
          <TimeOffForm
            defaultDay={today}
            onDone={(r) => {
              setOpen(false);
              setMessage(r.ok ? r.message ?? null : null);
              router.refresh();
            }}
          />
        )}
      </BottomSheet>
    </Card>
  );
}

// ---------------------------------------------------------------- pravidla

function RulesCard({ initial }: { initial: Rules }) {
  const [rules, setRules] = useState(initial);
  const state = useAutoSave(rules, saveCalendarRulesAction);
  const set = <K extends keyof Rules>(key: K, value: Rules[K]) => setRules((r) => ({ ...r, [key]: value }));
  const row = "flex items-center justify-between gap-3 border-b border-border py-2.5 last:border-0";

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Pravidla rezervací</h2>
        <SaveBadge state={state} />
      </div>
      <div className="mt-1">
        <SelectRow label="Délka tréninku" value={rules.slotMinutes} onChange={(v) => set("slotMinutes", v)} options={[30, 45, 60, 90, 120].map((m) => ({ value: m, label: `${m} min` }))} />
        <SelectRow label="Lidí naráz" value={rules.capacity} onChange={(v) => set("capacity", v)} options={[1, 2, 3, 4, 5, 6, 8, 10].map((n) => ({ value: n, label: n === 1 ? "1 (osobní)" : `${n}` }))} />
        <SelectRow label="Klienti vidí dopředu" value={rules.bookingHorizonDays} onChange={(v) => set("bookingHorizonDays", v)} options={[3, 7, 14, 21, 28].map((n) => ({ value: n, label: `${n} dní` }))} />
        <SelectRow label="Zapsat se nejpozději" value={rules.bookingLeadHours} onChange={(v) => set("bookingLeadHours", v)} options={[0, 1, 2, 3, 6, 12, 24, 48].map((n) => ({ value: n, label: n === 0 ? "kdykoli" : `${n} h předem` }))} />
        <SelectRow label="Zrušit zdarma do" value={rules.cancelHours} onChange={(v) => set("cancelHours", v)} options={[0, 2, 6, 12, 24, 48].map((n) => ({ value: n, label: n === 0 ? "kdykoli" : `${n} h předem` }))} />
        <div className={row}>
          <span>
            <span className="block font-semibold">Schvalovat rezervace</span>
            <span className="block text-xs text-muted-foreground">Rezervace klienta počká na tvoje potvrzení.</span>
          </span>
          <Switch checked={rules.requireApproval} onChange={(v) => set("requireApproval", v)} label="Schvalovat rezervace" />
        </div>
        <div className={row}>
          <span>
            <span className="block font-semibold">Odečítat vstupy z karty</span>
            <span className="block text-xs text-muted-foreground">Po tréninku, neúčasti i pozdním zrušení.</span>
          </span>
          <Switch checked={rules.autoDeductPass} onChange={(v) => set("autoDeductPass", v)} label="Odečítat vstupy z karty" />
        </div>
      </div>
    </Card>
  );
}

function SelectRow({ label, value, onChange, options }: { label: string; value: number; onChange: (v: number) => void; options: { value: number; label: string }[] }) {
  return (
    <label className="flex items-center justify-between gap-3 border-b border-border py-2.5">
      <span className="font-semibold">{label}</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} className={cn(selectClass, "min-h-10 w-auto min-w-36 text-sm")}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// ------------------------------------------------------- kalendář v telefonu

function PhoneLink({ url }: { url: string | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [copied, setCopied] = useState(false);
  const create = () =>
    startTransition(async () => {
      await regenerateCalendarLinkAction();
      router.refresh();
    });
  return (
    <details className="group rounded-[var(--radius-card)] border border-border bg-surface p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-base font-bold">
        Tréninky v kalendáři telefonu
        <ChevronDown className="size-5 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <p className="mt-2 text-sm text-muted-foreground">V Google nebo Apple kalendáři zvol Přidat kalendář → Z adresy URL a vlož odkaz. Nikomu ho neposílej.</p>
      {url ? (
        <>
          <p className="mt-2 flex items-center gap-2 rounded-[var(--radius-button)] bg-surface-muted px-3 py-2">
            <Link2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate font-mono text-xs">{url}</span>
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(url);
                setCopied(true);
              }}
            >
              <Copy aria-hidden="true" /> {copied ? "Zkopírováno" : "Kopírovat"}
            </Button>
            <Button variant="ghost" disabled={pending} onClick={create}>
              Nový odkaz
            </Button>
          </div>
        </>
      ) : (
        <Button className="mt-2" variant="secondary" disabled={pending} onClick={create}>
          <Link2 aria-hidden="true" /> Vytvořit odkaz
        </Button>
      )}
    </details>
  );
}
