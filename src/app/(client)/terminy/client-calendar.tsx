"use client";

import { useState, useTransition } from "react";
import Link from "@/components/ui/app-link";
import { useRouter } from "next/navigation";
import { Bell, BellOff, CalendarDays, CalendarPlus, Check, Clock, CreditCard, Lock, Repeat } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AutoRefresh } from "@/components/calendar/auto-refresh";
import { BottomSheet } from "@/components/calendar/bottom-sheet";
import { Switch } from "@/components/calendar/controls";
import { capitalize, dayLabel } from "@/lib/calendar/time";
import type { ClientCalendarData, ClientSlot } from "@/server/queries/calendar";
import { bookSlotAction, cancelMyBookingAction, endMySeriesAction, myCalendarTokenAction, toggleWaitlistAction, type BookingResult } from "@/server/actions/booking";

export function ClientCalendar({ data, selectedDay, trainerLink = false }: { data: ClientCalendarData; selectedDay: string | undefined; trainerLink?: boolean }) {
  const router = useRouter();
  const [day, setDay] = useState(selectedDay);
  const [slot, setSlot] = useState<ClientSlot | null>(null);
  const [weekly, setWeekly] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  const current = data.days.find((d) => d.ymd === day) ?? data.days[0];
  const next = data.upcoming[0];

  const act = (work: () => Promise<BookingResult>, closeOnSuccess = true) =>
    startTransition(async () => {
      const result = await work();
      setMessage(result.ok ? { text: result.message } : { text: result.error, error: true });
      if (result.ok) {
        if (closeOnSuccess) setSlot(null);
        setConfirmCancel(null);
        router.refresh();
      }
    });

  const open = (s: ClientSlot) => {
    setMessage(null);
    setWeekly(false);
    setSlot(s);
  };

  const hasHours = data.days.some((d) => d.slots.length > 0);

  return (
    <div className="mx-auto w-full max-w-xl">
      <AutoRefresh paused={slot !== null} />
      <div className="flex items-end justify-between gap-3">
        <div>
          <span aria-hidden="true" className="mb-2 block h-1 w-12 rounded-full bg-primary" />
          <h1 className="text-3xl font-bold tracking-tight">Rezervace</h1>
        </div>
        {trainerLink && (
          <Link href="/kalendar" className="flex min-h-11 items-center gap-2 rounded-[var(--radius-button)] border border-border bg-surface px-3 text-sm font-bold">
            <CalendarDays className="size-4 text-primary-strong" aria-hidden="true" /> Trenérský kalendář
          </Link>
        )}
      </div>

      {next ? (
        <div className="mt-4 rounded-[var(--radius-card)] border-t-[3px] border-primary! bg-foreground p-4 text-background">
          <p className="text-sm font-bold text-background/65">{next.pending ? "Čeká na potvrzení trenéra" : "Příští trénink"}</p>
          <p className="mt-1 text-2xl font-extrabold tracking-tight">{next.label}</p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            {next.recurring ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/20 px-2.5 py-1 text-xs font-bold text-primary">
                <Repeat className="size-3.5" aria-hidden="true" /> Pravidelně
              </span>
            ) : (
              <span />
            )}
            {data.passLeft !== null && (
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-background/65">
                <CreditCard className="size-4" aria-hidden="true" /> Zbývá {data.passLeft} {plural(data.passLeft)}
              </span>
            )}
          </div>
        </div>
      ) : (
        data.passLeft !== null && (
          <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
            <CreditCard className="size-4" aria-hidden="true" /> Na kartě zbývá {data.passLeft} {plural(data.passLeft)}
          </p>
        )
      )}

      {message && !slot && (
        <p role="status" className={cn("mt-3 rounded-[var(--radius-button)] px-4 py-2.5 text-sm font-semibold", message.error ? "bg-danger/10 text-danger" : "bg-primary/15")}>
          {message.text}
        </p>
      )}

      {!hasHours ? (
        <Card className="mt-5 p-6 text-center">
          <Clock className="mx-auto size-10 text-muted-foreground" aria-hidden="true" />
          <p className="mt-3 text-lg font-bold">Zatím žádné volné termíny</p>
          <p className="mt-1 text-muted-foreground">Trenér ještě nevypsal, kdy trénuje. Zkus to později.</p>
        </Card>
      ) : (
        <>
          <div className="-mx-3 mt-5 flex gap-1.5 overflow-x-auto px-3 pb-1" role="tablist" aria-label="Den">
            {data.days.map((d) => {
              const active = d.ymd === current?.ymd;
              const mine = d.slots.some((s) => s.state === "mine" || s.state === "pending");
              return (
                <button
                  key={d.ymd}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setDay(d.ymd)}
                  className={cn(
                    "flex min-w-[3.1rem] flex-1 flex-col items-center rounded-[10px] border py-1.5 text-[11px] font-bold",
                    active ? "border-foreground! bg-foreground text-background" : "border-border bg-surface text-muted-foreground",
                  )}
                >
                  {d.isToday ? "Dnes" : d.short}
                  <span className={cn("font-time text-xl leading-tight", active ? "text-background" : "text-foreground")}>{d.day}</span>
                  <span aria-hidden="true" className={cn("mt-0.5 size-1.5 rounded-full", mine ? "bg-primary" : d.freeCount > 0 ? "bg-primary/50" : "bg-border")} />
                </button>
              );
            })}
          </div>

          {current && (
            <section className="mt-4" aria-label={capitalize(dayLabel(current.ymd))}>
              <h2 className="mb-2 text-base font-bold text-muted-foreground">
                {capitalize(dayLabel(current.ymd))} · {current.freeCount ? `${current.freeCount} ${current.freeCount === 1 ? "volná hodina" : current.freeCount < 5 ? "volné hodiny" : "volných hodin"}` : "bez volných hodin"}
              </h2>
              {current.slots.length === 0 ? (
                <Card className="p-5 text-center text-muted-foreground">Tenhle den trenér netrénuje.</Card>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {current.slots.map((s) => (
                    <SlotTile key={s.startMinute} slot={s} onClick={() => open(s)} />
                  ))}
                </div>
              )}
            </section>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Termíny se otevírají {data.rules.bookingHorizonDays} dní dopředu. Zrušit zdarma můžeš do {data.rules.cancelHours} h před začátkem.
          </p>
        </>
      )}

      {(data.upcoming.length > 0 || data.series.length > 0) && (
        <section className="mt-6">
          <h2 className="mb-2 text-xl font-bold">Moje termíny</h2>
          {data.series.length > 0 && (
            <ul className="mb-2 flex flex-col gap-2">
              {data.series.map((s) => (
                <li key={s.id}>
                  <Card className="flex items-center gap-3 p-3">
                    <Repeat className="size-5 shrink-0 text-primary-strong" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">{s.label}</span>
                      {s.requested && <span className="block text-xs font-semibold text-warning">Čeká na potvrzení trenéra</span>}
                    </span>
                    {confirmCancel === s.id ? (
                      <Button size="default" variant="danger" disabled={pending} onClick={() => act(() => endMySeriesAction(s.id))}>
                        Ukončit
                      </Button>
                    ) : (
                      <Button size="default" variant="ghost" onClick={() => setConfirmCancel(s.id)}>
                        Ukončit
                      </Button>
                    )}
                  </Card>
                </li>
              ))}
            </ul>
          )}
          <ul className="flex flex-col gap-2">
            {(showAll ? data.upcoming : data.upcoming.slice(0, 3)).map((b) => (
              <li key={b.id}>
                <Card className="flex items-center gap-3 p-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold">
                      {b.label}
                      {b.recurring && <Repeat className="ml-1.5 inline size-4 text-primary-strong" aria-label="pravidelně" />}
                    </span>
                    <span className={cn("block text-xs font-semibold", b.pending ? "text-warning" : "text-muted-foreground")}>
                      {b.pending ? "Čeká na potvrzení" : b.lateCancel ? "Po lhůtě — zrušení strhne vstup" : `Zrušit zdarma do ${b.freeCancelUntil}`}
                    </span>
                  </span>
                  <a href={`/api/kalendar/termin/${b.id}`} aria-label="Přidat do kalendáře v telefonu" className="flex size-11 items-center justify-center rounded-[var(--radius-button)] text-muted-foreground hover:bg-surface-muted">
                    <CalendarPlus className="size-5" aria-hidden="true" />
                  </a>
                  {confirmCancel === b.id ? (
                    <Button size="default" variant="danger" disabled={pending} onClick={() => act(() => cancelMyBookingAction(b.id))}>
                      Opravdu zrušit
                    </Button>
                  ) : (
                    <Button size="default" variant="secondary" onClick={() => setConfirmCancel(b.id)}>
                      Zrušit
                    </Button>
                  )}
                </Card>
              </li>
            ))}
          </ul>
          {data.upcoming.length > 3 && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 w-full rounded-[var(--radius-button)] py-2.5 text-sm font-bold text-primary-strong">
              {showAll ? "Zobrazit méně" : `Zobrazit všechny (${data.upcoming.length})`}
            </button>
          )}
        </section>
      )}

      <PhoneCalendar />

      <SlotSheet
        slot={slot}
        data={data}
        weekly={weekly}
        setWeekly={setWeekly}
        pending={pending}
        error={message?.error ? message.text : null}
        onClose={() => setSlot(null)}
        onBook={(s) => act(() => bookSlotAction({ ymd: s.ymd, startMinute: s.startMinute, weekly }))}
        onCancel={(id) => act(() => cancelMyBookingAction(id))}
        onWaitlist={(s) => act(() => toggleWaitlistAction(s.ymd, s.startMinute))}
      />
    </div>
  );
}

function plural(n: number) {
  return n === 1 ? "vstup" : n > 1 && n < 5 ? "vstupy" : "vstupů";
}

function SlotTile({ slot, onClick }: { slot: ClientSlot; onClick: () => void }) {
  const styles: Record<ClientSlot["state"], string> = {
    free: "border-2 border-primary! bg-primary/10",
    full: "bg-surface-muted text-muted-foreground",
    blocked: "bg-surface-muted text-muted-foreground",
    mine: "bg-foreground text-background",
    pending: "border-2 border-warning/70! bg-warning/10",
  };
  const sub: Record<ClientSlot["state"], string> = {
    free: slot.spotsLeft > 1 ? `Volno · ${slot.spotsLeft} místa` : "Volno",
    full: slot.waitlisted ? "Čekáš na místo" : "Obsazeno",
    blocked: "Nedostupné",
    mine: "Tvůj trénink",
    pending: "Čeká na potvrzení",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("relative flex aspect-square flex-col justify-between rounded-[14px] p-2.5 text-left transition-transform active:scale-[0.97]", styles[slot.state])}
      aria-label={`${slot.label}: ${sub[slot.state]}`}
    >
      <span className={cn("font-time text-[26px] leading-none", slot.state === "mine" ? "text-background" : "text-foreground")}>{slot.label}</span>
      {slot.state === "mine" && slot.recurring && <Repeat className="absolute right-2.5 top-3 size-4 text-primary" aria-hidden="true" />}
      {(slot.state === "full" || slot.state === "blocked") && (slot.waitlisted ? <Bell className="absolute right-2.5 top-3 size-4" aria-hidden="true" /> : <Lock className="absolute right-2.5 top-3 size-4" aria-hidden="true" />)}
      <span className={cn("text-xs font-bold leading-tight", slot.state === "free" && "text-primary-strong", slot.state === "mine" && "text-primary", slot.state === "pending" && "text-warning")}>{sub[slot.state]}</span>
    </button>
  );
}

function SlotSheet({
  slot,
  data,
  weekly,
  setWeekly,
  pending,
  error,
  onClose,
  onBook,
  onCancel,
  onWaitlist,
}: {
  slot: ClientSlot | null;
  data: ClientCalendarData;
  weekly: boolean;
  setWeekly: (v: boolean) => void;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onBook: (slot: ClientSlot) => void;
  onCancel: (bookingId: string) => void;
  onWaitlist: (slot: ClientSlot) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  if (!slot) return <BottomSheet open={false} onOpenChange={() => onClose()} title="">{null}</BottomSheet>;
  const title = capitalize(dayLabel(slot.ymd));
  const booking = data.upcoming.find((b) => b.id === slot.bookingId);
  const row = "flex items-center justify-between gap-3 border-b border-border py-3 text-[15px] last:border-0";

  return (
    <BottomSheet
      open
      onOpenChange={(v) => {
        if (!v) {
          setConfirm(false);
          onClose();
        }
      }}
      title={title}
      description={`${slot.label} – ${slot.endLabel}`}
    >
      {error && (
        <p role="alert" className="mb-3 rounded-[var(--radius-button)] bg-danger/10 px-3 py-2 text-sm font-semibold text-danger">
          {error}
        </p>
      )}

      {slot.state === "free" && (
        <>
          <div className="rounded-[var(--radius-button)] border border-border px-4">
            <div className={row}>
              <span>Trenér</span>
              <span className="font-bold">{data.trainerName}</span>
            </div>
            {data.passLeft !== null && (
              <div className={row}>
                <span>Z karty se odečte</span>
                <span className="font-bold">1 vstup (zbyde {Math.max(0, data.passLeft - 1)})</span>
              </div>
            )}
            <div className={row}>
              <span>Zrušit zdarma</span>
              <span className="font-bold">do {data.rules.cancelHours} h předem</span>
            </div>
          </div>
          {data.passLeft === 0 && <p className="mt-3 text-sm font-semibold text-warning">Na kartě už nemáš vstupy. Domluv se s trenérem na nové kartě.</p>}
          <div className="flex items-center justify-between gap-3 px-1 py-4">
            <span className="text-[15px] font-semibold">Chci tenhle čas každý týden</span>
            <Switch checked={weekly} onChange={setWeekly} label="Chci tenhle čas každý týden" />
          </div>
          <Button size="xl" disabled={pending} onClick={() => onBook(slot)}>
            <Check aria-hidden="true" /> {data.rules.requireApproval ? "Požádat o termín" : "Rezervovat"}
          </Button>
          <p className="mt-2 text-center text-xs text-muted-foreground">
            {data.rules.requireApproval ? "Trenér termín potvrdí, do té doby ho nikdo jiný nezabere." : "Termín se hned zamkne pro ostatní."}
            {weekly && " O pravidelný čas požádáš trenéra."}
          </p>
        </>
      )}

      {(slot.state === "mine" || slot.state === "pending") && slot.bookingId && (
        <>
          <p className="text-lg font-bold">{slot.state === "pending" ? "Čeká na potvrzení trenéra" : "Tady trénuješ"}</p>
          {booking && <p className="mt-1 text-sm text-muted-foreground">{booking.lateCancel ? "Po lhůtě — zrušení strhne vstup z karty." : `Zrušit zdarma můžeš do ${booking.freeCancelUntil}.`}</p>}
          <div className="mt-4 grid gap-2">
            <Button asChild variant="secondary">
              <a href={`/api/kalendar/termin/${slot.bookingId}`}>
                <CalendarPlus aria-hidden="true" /> Přidat do kalendáře v telefonu
              </a>
            </Button>
            {confirm ? (
              <Button variant="danger" disabled={pending} onClick={() => onCancel(slot.bookingId!)}>
                Opravdu zrušit
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => setConfirm(true)}>
                Zrušit trénink
              </Button>
            )}
          </div>
        </>
      )}

      {slot.state === "full" && (
        <>
          <p className="text-lg font-bold">Tahle hodina je obsazená</p>
          <p className="mt-1 text-sm text-muted-foreground">Když se uvolní, pošleme ti upozornění. Kdo se zapíše první, má ji.</p>
          <Button size="xl" className="mt-4" variant={slot.waitlisted ? "secondary" : "primary"} disabled={pending} onClick={() => onWaitlist(slot)}>
            {slot.waitlisted ? <BellOff aria-hidden="true" /> : <Bell aria-hidden="true" />}
            {slot.waitlisted ? "Už nečekat" : "Dát vědět, až se uvolní"}
          </Button>
        </>
      )}

      {slot.state === "blocked" && (
        <>
          <p className="text-lg font-bold">Tenhle čas není k dispozici</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Buď je moc brzo (zapsat se jde nejpozději {data.rules.bookingLeadHours} h předem), nebo má trenér zabráno.
          </p>
        </>
      )}
    </BottomSheet>
  );
}

function PhoneCalendar() {
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();
  const load = () =>
    startTransition(async () => {
      const result = await myCalendarTokenAction(false);
      if (result.ok) setUrl(`${window.location.origin}/api/kalendar/${result.token}`);
    });
  return (
    <section className="mt-6 rounded-[var(--radius-card)] border border-border p-4">
      <h2 className="flex items-center gap-2 text-base font-bold">
        <CalendarPlus className="size-5 text-primary-strong" aria-hidden="true" /> Tréninky v kalendáři telefonu
      </h2>
      {url ? (
        <>
          <p className="mt-1 text-sm text-muted-foreground">V Google nebo Apple kalendáři zvol Přidat kalendář → Z adresy URL a vlož odkaz.</p>
          <p className="mt-2 truncate rounded-[var(--radius-button)] bg-surface-muted px-3 py-2 font-mono text-xs">{url}</p>
          <Button
            className="mt-2"
            variant="secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(url);
              setCopied(true);
            }}
          >
            {copied ? "Zkopírováno" : "Kopírovat odkaz"}
          </Button>
        </>
      ) : (
        <Button className="mt-2" variant="secondary" disabled={pending} onClick={load}>
          Získat odkaz
        </Button>
      )}
    </section>
  );
}
