"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "@/components/ui/app-link";
import { useRouter } from "next/navigation";
import { CalendarClock, Check, ChevronLeft, ChevronRight, Lock, MoveRight, Plus, Repeat, Settings2, Undo2, UserX, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AutoRefresh } from "@/components/calendar/auto-refresh";
import { BottomSheet } from "@/components/calendar/bottom-sheet";
import { Chip, FieldLabel, Segmented, selectClass } from "@/components/calendar/controls";
import { capitalize, dayLabel, everyWeekdayLabel, minutesLabel } from "@/lib/calendar/time";
import type { CellItem, TrainerCalendarData, TrainerCell } from "@/server/queries/calendar";
import {
  addBlockAction,
  cancelBookingAction,
  createBookingAction,
  decideBookingAction,
  decideSeriesAction,
  moveBookingAction,
  removeBlockAction,
  setAttendanceAction,
  undoMoveAction,
  type CalendarResult,
  type MoveUndo,
} from "@/server/actions/calendar";

type Props = {
  data: TrainerCalendarData;
  view: "week" | "day";
  monday: string;
  selectedDay: string;
  today: string;
  weekLabel: string;
  prevMonday: string;
  nextMonday: string;
};

type Moving = { bookingId: string; label: string };

export function TrainerCalendar(props: Props) {
  const { data, view, monday, selectedDay, today } = props;
  const router = useRouter();
  const [openCell, setOpenCell] = useState<TrainerCell | null>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean; undo?: MoveUndo } | null>(null);
  const [pending, startTransition] = useTransition();
  const [showOffHours, setShowOffHours] = useState(false);

  const day = data.days.find((d) => d.ymd === selectedDay) ?? data.days[0];

  const act = (work: () => Promise<CalendarResult>, after?: () => void) =>
    startTransition(async () => {
      const result = await work();
      if (result.ok) {
        setMessage(result.message ? { text: result.message, undo: result.undo } : null);
        after?.();
        router.refresh();
      } else {
        setMessage({ text: result.error, error: true });
      }
    });

  const onCell = (cell: TrainerCell) => {
    if (moving) {
      if (cell.past) return setMessage({ text: "Do minulosti přesunout nejde.", error: true });
      act(() => moveBookingAction({ bookingId: moving.bookingId, ymd: cell.ymd, startMinute: cell.hour * 60 }), () => setMoving(null));
      return;
    }
    setMessage(null);
    setOpenCell(cell);
  };

  const viewHref = (next: "week" | "day") => (next === "day" ? `/kalendar?den=${selectedDay}` : `/kalendar?pohled=tyden&tyden=${monday}`);
  const navHref = (target: string) => (view === "day" ? `/kalendar?den=${target}` : `/kalendar?pohled=tyden&tyden=${target}`);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <AutoRefresh paused={openCell !== null || moving !== null} />

      <div className="flex items-end justify-between gap-3">
        <div>
          <span aria-hidden="true" className="mb-2 block h-1 w-12 rounded-full bg-primary" />
          <h1 className="text-3xl font-bold tracking-tight">Kalendář</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/kalendar/nastaveni" aria-label="Kdy trénuji – nastavení" title="Kdy trénuji" className="flex size-11 items-center justify-center rounded-[var(--radius-button)] border border-border bg-surface text-muted-foreground hover:text-foreground">
            <Settings2 className="size-5" aria-hidden="true" />
          </Link>
          <div className="w-36">
            <Segmented
              label="Zobrazení"
              value={view}
              options={[{ value: "day", label: "Den" }, { value: "week", label: "Týden" }]}
              onChange={(next) => router.push(viewHref(next))}
            />
          </div>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-2">
        <Link href={navHref(view === "day" ? addDaysClient(selectedDay, -1) : props.prevMonday)} aria-label="Předchozí" className="flex size-11 items-center justify-center rounded-[var(--radius-button)] border border-border bg-surface">
          <ChevronLeft className="size-5" aria-hidden="true" />
        </Link>
        <p className="flex-1 text-center text-base font-bold">{view === "day" ? capitalize(dayLabel(selectedDay)) : props.weekLabel}</p>
        <Link href={navHref(view === "day" ? addDaysClient(selectedDay, 1) : props.nextMonday)} aria-label="Další" className="flex size-11 items-center justify-center rounded-[var(--radius-button)] border border-border bg-surface">
          <ChevronRight className="size-5" aria-hidden="true" />
        </Link>
        <Link href={view === "day" ? `/kalendar?den=${today}` : "/kalendar?pohled=tyden"} className="flex min-h-11 items-center rounded-[var(--radius-button)] border border-border bg-surface px-3 text-sm font-bold">
          Dnes
        </Link>
      </div>


      {message && (
        <div role="status" className={cn("mt-3 flex items-center gap-3 rounded-[var(--radius-button)] px-4 py-2.5 text-sm font-semibold", message.error ? "bg-danger/10 text-danger" : "bg-primary/15 text-foreground")}>
          <span className="flex-1">{message.text}</span>
          {message.undo && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                const undo = message.undo!;
                act(() => undoMoveAction(undo));
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-foreground px-3 text-sm font-bold text-background"
            >
              <Undo2 className="size-4" aria-hidden="true" /> Vrátit
            </button>
          )}
        </div>
      )}

      {moving && (
        <div className="sticky top-2 z-30 mt-3 flex items-center gap-3 rounded-[var(--radius-button)] bg-foreground px-4 py-3 text-background shadow-lg">
          <MoveRight className="size-5 shrink-0 text-primary" aria-hidden="true" />
          <p className="flex-1 text-sm font-semibold">Klepni na nový čas pro {moving.label}</p>
          <button type="button" onClick={() => setMoving(null)} className="rounded-md px-2 py-1 text-sm font-bold underline">
            Zrušit
          </button>
        </div>
      )}

      {!data.hasWorkingHours && (
        <Card className="mt-4 flex items-center gap-3 p-4">
          <CalendarClock className="size-6 shrink-0 text-primary-strong" aria-hidden="true" />
          <p className="flex-1 text-sm font-semibold">Nastav si, kdy trénuješ. Klienti pak uvidí volné hodiny.</p>
          <Button asChild size="default">
            <Link href="/kalendar/nastaveni">Nastavit</Link>
          </Button>
        </Card>
      )}

      {data.pending.length > 0 && <PendingRequests items={data.pending} disabled={pending} onDecide={act} />}

      {view === "week" ? (
        <WeekGrid data={data} onCell={onCell} />
      ) : (
        <>
          <DayStrip days={data.days} selected={selectedDay} />
          <DayTiles cells={showOffHours ? day.cells : day.cells.filter((c) => c.inHours || c.items.length > 0 || c.block)} onCell={onCell} />
          {day.cells.some((c) => !c.inHours && c.items.length === 0 && !c.block) && (
            <button type="button" onClick={() => setShowOffHours((v) => !v)} className="mt-3 w-full py-2 text-sm font-bold text-muted-foreground underline">
              {showOffHours ? "Skrýt hodiny mimo pracovní dobu" : "Ukázat i hodiny mimo pracovní dobu"}
            </button>
          )}
        </>
      )}

      <Legend />

      <CellSheet
        key={openCell ? `${openCell.ymd}-${openCell.hour}` : "zavreno"}
        cell={openCell}
        data={data}
        pending={pending}
        error={message?.error ? message.text : null}
        onClose={() => { setOpenCell(null); setMessage(null); }}
        onAction={(work, after) => act(work, () => { setOpenCell(null); after?.(); })}
        onMove={(item) => {
          setOpenCell(null);
          setMoving({ bookingId: item.bookingId, label: `${item.clientName} (${item.timeRange})` });
          setMessage(null);
        }}
      />
    </div>
  );
}

function addDaysClient(ymd: string, days: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// ------------------------------------------------------------------- týden

function WeekGrid({ data, onCell }: { data: TrainerCalendarData; onCell: (cell: TrainerCell) => void }) {
  return (
    <div className="mt-4">
      <div className="grid grid-cols-[2.1rem_repeat(7,minmax(0,1fr))] gap-1 sm:gap-1.5">
        <div />
        {data.days.map((d) => (
          <Link key={d.ymd} href={`/kalendar?den=${d.ymd}`} className="flex flex-col items-center pb-1 text-xs font-bold text-muted-foreground">
            {d.short}
            <span className={cn("font-time mt-0.5 flex h-7 min-w-7 items-center justify-center rounded-md text-xl text-foreground", d.isToday && "bg-primary text-primary-foreground")}>{d.day}</span>
          </Link>
        ))}
        {data.hours.map((hour, hourIndex) => (
          <WeekRow key={hour} hour={hour} cells={data.days.map((d) => d.cells[hourIndex])} onCell={onCell} />
        ))}
      </div>
    </div>
  );
}

function WeekRow({ hour, cells, onCell }: { hour: number; cells: TrainerCell[]; onCell: (cell: TrainerCell) => void }) {
  return (
    <>
      <div className="font-time flex h-10 items-center justify-end pr-1 text-[15px] text-foreground sm:h-12">{minutesLabel(hour * 60)}</div>
      {cells.map((cell) => (
        <WeekCell key={cell.ymd} cell={cell} onClick={() => onCell(cell)} />
      ))}
    </>
  );
}

function cellAria(cell: TrainerCell) {
  const when = `${dayLabel(cell.ymd)} ${cell.label}`;
  if (cell.items.length) return `${when}: ${cell.items.map((i) => i.clientName + (i.status === "PENDING" ? " (čeká)" : "")).join(", ")}`;
  if (cell.block) return `${when}: obsazeno${cell.block.reason ? ` – ${cell.block.reason}` : ""}`;
  if (cell.past) return `${when}: proběhlo`;
  return `${when}: ${cell.inHours ? "volno" : "mimo pracovní dobu"}`;
}

function WeekCell({ cell, onClick }: { cell: TrainerCell; onClick: () => void }) {
  const first = cell.items[0];
  const pendingOnly = cell.items.length > 0 && cell.items.every((i) => i.status === "PENDING");
  const over = cell.items.length > cell.capacity;
  const base = "relative flex h-10 min-w-0 items-center justify-center rounded-[9px] text-[11px] font-extrabold transition-transform active:scale-95 sm:h-12 sm:text-xs";
  let content: React.ReactNode = null;
  let cls = "";

  if (cell.items.length > 0) {
    cls = pendingOnly ? "border-[1.5px] border-warning! bg-warning/15 text-warning" : "bg-foreground text-background cal-booked";
    content = cell.capacity > 1 || cell.items.length > 1 ? `${cell.items.length}/${cell.capacity}` : first.initials;
  } else if (cell.block) {
    // Obsazeno vypadá jako trénink, jen bez iniciálů.
    cls = "bg-foreground cal-booked";
  } else if (cell.inHours && !cell.past) {
    cls = "border-[1.5px] border-primary! bg-primary/10";
    content = <span aria-hidden="true" className="size-1.5 rounded-full bg-primary-strong" />;
  } else {
    // Prázdná hodina, která proběhla nebo je mimo pracovní dobu — jen obrys.
    cls = "border border-dashed border-border";
  }

  return (
    <button type="button" onClick={onClick} aria-label={cellAria(cell)} className={cn(base, cls, over && "ring-2 ring-danger")}>
      {content}
      {cell.items.some((i) => i.recurring) && <span aria-hidden="true" className="absolute right-1 top-1 size-1.5 rounded-full bg-primary" />}
    </button>
  );
}

// --------------------------------------------------------------------- den

function DayStrip({ days, selected }: { days: TrainerCalendarData["days"]; selected: string }) {
  return (
    <div className="mt-4 grid grid-cols-7 gap-1.5">
      {days.map((d) => (
        <Link
          key={d.ymd}
          href={`/kalendar?den=${d.ymd}`}
          aria-current={d.ymd === selected ? "date" : undefined}
          className={cn(
            "flex flex-col items-center rounded-[10px] border py-1.5 text-[11px] font-bold",
            d.ymd === selected ? "border-foreground! bg-foreground text-background" : "border-border bg-surface text-muted-foreground",
          )}
        >
          {d.short}
          <span className={cn("font-time text-xl leading-tight", d.ymd === selected ? "text-background" : "text-foreground", d.isToday && d.ymd !== selected && "text-primary-strong")}>{d.day}</span>
          <span aria-hidden="true" className={cn("mt-0.5 size-1.5 rounded-full", d.count > 0 ? "bg-primary" : "bg-transparent")} />
        </Link>
      ))}
    </div>
  );
}

function DayTiles({ cells, onCell }: { cells: TrainerCell[]; onCell: (cell: TrainerCell) => void }) {
  return (
    <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
      {cells.map((cell) => {
        const pendingOnly = cell.items.length > 0 && cell.items.every((i) => i.status === "PENDING");
        let cls = "border border-dashed border-border text-muted-foreground";
        let sub: React.ReactNode = "Mimo pracovní dobu";
        if (cell.items.length > 0) {
          cls = pendingOnly ? "border-2 border-warning! bg-warning/10" : "bg-foreground text-background cal-booked";
          sub = (
            <>
              {cell.items.length === 1 ? cell.items[0].clientName : `${cell.items.length} z ${cell.capacity} míst`}
              {pendingOnly && <span className="block text-warning">čeká na potvrzení</span>}
            </>
          );
        } else if (cell.block) {
          cls = "bg-foreground text-background";
          sub = cell.block.reason || "Obsazeno";
        } else if (cell.inHours && !cell.past) {
          cls = "border-2 border-primary! bg-primary/10";
          sub = <span className="text-primary-strong">Volno</span>;
        } else if (cell.past) {
          sub = "";
        }
        return (
          <button
            key={cell.hour}
            type="button"
            onClick={() => onCell(cell)}
            aria-label={cellAria(cell)}
            className={cn("relative flex aspect-square flex-col justify-between rounded-[14px] p-2.5 text-left transition-transform active:scale-[0.97]", cls)}
          >
            <span className={cn("font-time text-[26px] leading-none", (cell.items.length > 0 && !pendingOnly) || cell.block ? "text-background" : "text-foreground")}>{cell.label}</span>
            {cell.items.some((i) => i.recurring) && <Repeat className="absolute right-2.5 top-3 size-4 text-primary" aria-hidden="true" />}
            {cell.block && <Lock className="absolute right-2.5 top-3 size-4 text-background/70" aria-hidden="true" />}
            {!cell.block && cell.items.length === 0 && cell.inHours && !cell.past && <Plus className="absolute right-2.5 top-3 size-5 text-primary-strong" aria-hidden="true" />}
            <span className={cn("line-clamp-2 text-xs font-bold leading-tight", ((cell.items.length > 0 && !pendingOnly) || cell.block) && "text-background/80")}>{sub}</span>
          </button>
        );
      })}
    </div>
  );
}

function Legend() {
  const item = (swatch: React.ReactNode, label: string) => (
    <span className="inline-flex items-center gap-1.5">
      {swatch}
      {label}
    </span>
  );
  return (
    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs font-semibold text-muted-foreground">
      {item(<span className="size-3 rounded-[4px] border-[1.5px] border-primary! bg-primary/10" />, "Volno")}
      {item(<span className="size-3 rounded-[4px] bg-foreground cal-booked" />, "Trénink")}
      {item(<span className="relative size-3 rounded-[4px] bg-foreground cal-booked"><span className="absolute right-0.5 top-0.5 size-1 rounded-full bg-primary" /></span>, "Pravidelný")}
      {item(<span className="size-3 rounded-[4px] border-[1.5px] border-warning! bg-warning/15" />, "Čeká na potvrzení")}
      {item(<span className="size-3 rounded-[4px] bg-foreground cal-booked" />, "Obsazeno (bez jména)")}
    </div>
  );
}

// ---------------------------------------------------------------- žádosti

function PendingRequests({
  items,
  disabled,
  onDecide,
}: {
  items: TrainerCalendarData["pending"];
  disabled: boolean;
  onDecide: (work: () => Promise<CalendarResult>) => void;
}) {
  return (
    <Card className="cal-pending mt-4 border-warning/40! p-4">
      <h2 className="text-lg font-bold">Čeká na tebe ({items.length})</h2>
      <ul className="mt-2 flex flex-col divide-y divide-border">
        {items.map((item) => (
          <li key={item.kind + item.id} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="font-bold">{item.clientName}</p>
              <p className="text-sm text-muted-foreground">{item.kind === "series" ? `Chce ${item.label}` : item.label}</p>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <Button
                size="default"
                disabled={disabled}
                onClick={() => onDecide(() => (item.kind === "series" ? decideSeriesAction(item.id, true) : decideBookingAction(item.id, true)))}
              >
                <Check aria-hidden="true" /> Potvrdit
              </Button>
              <Button
                size="default"
                variant="secondary"
                disabled={disabled}
                onClick={() => onDecide(() => (item.kind === "series" ? decideSeriesAction(item.id, false) : decideBookingAction(item.id, false)))}
              >
                Zamítnout
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ------------------------------------------------------------ spodní panel

function CellSheet({
  cell,
  data,
  pending,
  error,
  onClose,
  onAction,
  onMove,
}: {
  cell: TrainerCell | null;
  data: TrainerCalendarData;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onAction: (work: () => Promise<CalendarResult>, after?: () => void) => void;
  onMove: (item: CellItem) => void;
}) {
  const [mode, setMode] = useState<"view" | "add" | "block">("view");
  const [freeMode, setFreeMode] = useState<"client" | "self">("client");
  const open = cell !== null;
  const title = cell ? `${capitalize(dayLabel(cell.ymd))} · ${cell.label}` : "";

  const close = (value: boolean) => {
    if (!value) {
      onClose();
      setMode("view");
      setFreeMode("client");
    }
  };

  if (!cell) return <BottomSheet open={false} onOpenChange={close} title="">{null}</BottomSheet>;

  const canAdd = !cell.past && !cell.block && cell.items.length < cell.capacity;
  const showAddDirectly = cell.items.length === 0 && !cell.block && !cell.past;
  const description = cell.block
    ? "Obsazeno"
    : cell.items.length
      ? cell.items.length > 1 ? `${cell.items.length} z ${cell.capacity} míst` : undefined
      : cell.past ? "Tahle hodina už proběhla" : cell.inHours ? "Volná hodina" : "Mimo pracovní dobu — trénink přidat jde";

  return (
    <BottomSheet open={open} onOpenChange={close} title={title} description={description}>
      {error && (
        <p role="alert" className="mb-3 rounded-[var(--radius-button)] bg-danger/10 px-3 py-2 text-sm font-semibold text-danger">
          {error}
        </p>
      )}
      {cell.block && (
        <div className="rounded-[var(--radius-button)] bg-foreground p-4 text-background">
          <p className="text-lg font-bold">{cell.block.reason || "Obsazeno"}</p>
          <p className="text-sm font-semibold text-background/70">{cell.block.range}</p>
          <Button className="mt-3" variant="secondary" disabled={pending} onClick={() => onAction(() => removeBlockAction(cell.block!.id))}>
            <X aria-hidden="true" /> Uvolnit tenhle čas
          </Button>
        </div>
      )}

      {cell.items.map((item) => (
        <BookingCard key={item.bookingId} item={item} pending={pending} onAction={onAction} onMove={() => onMove(item)} />
      ))}

      {showAddDirectly ? (
        <>
          <Segmented
            label="Co s touhle hodinou"
            className="mb-1"
            value={freeMode}
            onChange={setFreeMode}
            options={[
              { value: "client", label: "Zapsat klienta" },
              { value: "self", label: "Obsazeno" },
            ]}
          />
          {freeMode === "client" ? (
            <AddBookingForm cell={cell} data={data} pending={pending} onAction={onAction} />
          ) : (
            <BlockForm cell={cell} pending={pending} onAction={onAction} />
          )}
        </>
      ) : mode === "block" ? (
        <BlockForm cell={cell} pending={pending} onAction={onAction} />
      ) : mode === "add" && canAdd ? (
        <AddBookingForm cell={cell} data={data} pending={pending} onAction={onAction} />
      ) : (
        !cell.block &&
        !cell.past &&
        cell.items.length > 0 && (
          <div className="mt-1 grid grid-cols-2 gap-2">
            {canAdd && (
              <Button variant="secondary" onClick={() => setMode("add")}>
                <Plus aria-hidden="true" /> Další klient
              </Button>
            )}
            <Button variant="ghost" className={canAdd ? "" : "col-span-2"} onClick={() => setMode("block")}>
              <Lock aria-hidden="true" /> Obsazeno
            </Button>
          </div>
        )
      )}
    </BottomSheet>
  );
}

const ATTENDANCE: Record<string, string> = { ATTENDED: "Proběhl", NO_SHOW: "Nepřišel", EXCUSED: "Omluven", LATE_CANCEL: "Zrušil pozdě" };

function BookingCard({
  item,
  pending,
  onAction,
  onMove,
}: {
  item: CellItem;
  pending: boolean;
  onAction: (work: () => Promise<CalendarResult>) => void;
  onMove: () => void;
}) {
  const [confirmCancel, setConfirmCancel] = useState(false);
  return (
    <div className="mb-3 rounded-[var(--radius-button)] border border-border p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-extrabold">{item.clientName}</p>
          <p className="text-sm font-semibold text-muted-foreground">
            {item.timeRange}
            {item.templateName ? ` · ${item.templateName}` : ""}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          {item.recurring && (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary-strong">
              <Repeat className="size-3.5" aria-hidden="true" /> Pravidelně
            </span>
          )}
          {item.status === "PENDING" && <span className="rounded-full bg-warning/15 px-2 py-0.5 text-xs font-bold text-warning">Čeká na potvrzení</span>}
        </div>
      </div>
      {item.note && <p className="mt-2 text-sm">{item.note}</p>}

      {item.status === "PENDING" ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button disabled={pending} onClick={() => onAction(() => decideBookingAction(item.bookingId, true))}>
            <Check aria-hidden="true" /> Potvrdit
          </Button>
          <Button variant="secondary" disabled={pending} onClick={() => onAction(() => decideBookingAction(item.bookingId, false))}>
            Zamítnout
          </Button>
        </div>
      ) : item.past ? (
        <div className="mt-3">
          <p className="mb-1.5 text-sm font-bold text-muted-foreground">Docházka</p>
          <div className="grid grid-cols-3 gap-2">
            {(["ATTENDED", "NO_SHOW", "EXCUSED"] as const).map((value) => (
              <Chip key={value} active={item.attendance === value} onClick={() => onAction(() => setAttendanceAction(item.bookingId, value))}>
                {ATTENDANCE[value]}
              </Chip>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Proběhl i nepřišel strhne vstup z karty, omluva ho vrátí.</p>
        </div>
      ) : confirmCancel ? (
        <div className="mt-3 flex flex-col gap-2">
          <Button variant="danger" disabled={pending} onClick={() => onAction(() => cancelBookingAction(item.bookingId, "ONE"))}>
            Zrušit jen tento termín
          </Button>
          {item.recurring && (
            <Button variant="danger" disabled={pending} onClick={() => onAction(() => cancelBookingAction(item.bookingId, "FOLLOWING"))}>
              Zrušit tento i všechny další
            </Button>
          )}
          <Button variant="ghost" onClick={() => setConfirmCancel(false)}>
            Nechat
          </Button>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button variant="secondary" disabled={pending} onClick={onMove}>
            <MoveRight aria-hidden="true" /> Přesunout
          </Button>
          <Button variant="secondary" disabled={pending} onClick={() => setConfirmCancel(true)}>
            <UserX aria-hidden="true" /> Zrušit
          </Button>
        </div>
      )}
    </div>
  );
}

const QUICK_MINUTES = [0, 15, 30, 45];

function AddBookingForm({
  cell,
  data,
  pending,
  onAction,
}: {
  cell: TrainerCell;
  data: TrainerCalendarData;
  pending: boolean;
  onAction: (work: () => Promise<CalendarResult>) => void;
}) {
  const [query, setQuery] = useState("");
  const [clientId, setClientId] = useState<string | null>(null);
  const [minute, setMinute] = useState(0);
  const [duration, setDuration] = useState(data.rules.slotMinutes);
  const [repeat, setRepeat] = useState<"ONCE" | "WEEKLY" | "BIWEEKLY">("ONCE");
  const [until, setUntil] = useState<"NONE" | "DATE" | "COUNT">("NONE");
  const [untilDate, setUntilDate] = useState("");
  const [count, setCount] = useState(10);
  const [templateId, setTemplateId] = useState("");
  const [note, setNote] = useState("");
  const [showMore, setShowMore] = useState(false);
  const weekdayIndex = (new Date(`${cell.ymd}T00:00:00Z`).getUTCDay() + 6) % 7 + 1;
  const [weekdays, setWeekdays] = useState<number[]>([weekdayIndex]);

  const visibleClients = useMemo(() => {
    const q = normalize(query.trim());
    const busy = new Set(cell.items.map((i) => i.clientId));
    return data.clients.filter((c) => !busy.has(c.id) && (!q || normalize(c.name).includes(q)));
  }, [query, data.clients, cell.items]);
  const client = data.clients.find((c) => c.id === clientId);
  const templates = data.templates.filter((t) => t.clientId === clientId);
  const startMinute = cell.hour * 60 + minute;

  const submit = () => {
    if (!clientId) return;
    onAction(() =>
      createBookingAction({
        clientId,
        ymd: cell.ymd,
        startMinute,
        durationMin: duration,
        repeat,
        weekdays: repeat === "ONCE" ? undefined : weekdays,
        until: repeat === "ONCE" ? "NONE" : until,
        untilDate: repeat !== "ONCE" && until === "DATE" ? untilDate || null : null,
        count: repeat !== "ONCE" && until === "COUNT" ? count : null,
        templateId: templateId || null,
        note: note.trim() || null,
      }),
    );
  };

  if (data.clients.length === 0) {
    return <p className="text-sm text-muted-foreground">Nejdřív přidej klienta v sekci Klienti.</p>;
  }

  const saveLabel =
    repeat === "ONCE"
      ? `Uložit · ${minutesLabel(startMinute)}`
      : weekdays.length > 1
        ? `Uložit · ${weekdays.map((d) => SHORT_DAYS[d - 1]).join(", ")} ${minutesLabel(startMinute)}`
        : `Uložit · ${everyWeekdayLabel(weekdayIndex, repeat === "BIWEEKLY" ? 2 : 1)} ${minutesLabel(startMinute)}`;

  return (
    <div className="mt-1">
      <FieldLabel>Klient</FieldLabel>
      {data.clients.length > 12 && (
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Hledat klienta…" className={cn(selectClass, "mb-2")} type="search" />
      )}
      <div className="flex flex-wrap gap-1.5">
        {visibleClients.map((c) => (
          <Chip key={c.id} active={c.id === clientId} onClick={() => setClientId(c.id)}>
            {c.name}
          </Chip>
        ))}
        {visibleClients.length === 0 && <p className="text-sm text-muted-foreground">Nikdo neodpovídá hledání.</p>}
      </div>
      {client && (
        <p className="mt-1.5 text-xs font-semibold text-muted-foreground">
          {client.passLeft === null ? "Karta vstupů není nastavená." : `Na kartě zbývá ${client.passLeft} ${client.passLeft === 1 ? "vstup" : client.passLeft < 5 && client.passLeft > 0 ? "vstupy" : "vstupů"}.`}
        </p>
      )}

      <FieldLabel>Opakovat</FieldLabel>
      <Segmented
        label="Opakovat"
        value={repeat}
        onChange={setRepeat}
        options={[
          { value: "ONCE", label: "Jednou" },
          { value: "WEEKLY", label: "Každý týden" },
          { value: "BIWEEKLY", label: "Po 2 týdnech" },
        ]}
      />
      {repeat !== "ONCE" && (
        <>
          <FieldLabel>Ve dny</FieldLabel>
          <div className="grid grid-cols-7 gap-1">
            {SHORT_DAYS.map((label, index) => {
              const day = index + 1;
              const active = weekdays.includes(day);
              const locked = day === weekdayIndex;
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={active}
                  disabled={locked}
                  onClick={() => setWeekdays((list) => (active ? list.filter((d) => d !== day) : [...list, day].sort((a, b) => a - b)))}
                  className={cn(
                    "min-h-10 rounded-[var(--radius-button)] border text-sm font-bold",
                    active ? "border-foreground! bg-foreground text-background" : "border-border bg-surface",
                    locked && "opacity-100",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <FieldLabel>Do kdy</FieldLabel>
          <Segmented
            label="Do kdy"
            value={until}
            onChange={setUntil}
            options={[
              { value: "NONE", label: "Bez konce" },
              { value: "DATE", label: "Do data" },
              { value: "COUNT", label: "Počet" },
            ]}
          />
          {until === "DATE" && <input type="date" min={cell.ymd} value={untilDate} onChange={(e) => setUntilDate(e.target.value)} className={cn(selectClass, "mt-2")} aria-label="Poslední trénink" />}
          {until === "COUNT" && (
            <label className="mt-2 flex items-center gap-3 text-sm font-semibold">
              <input type="number" min={2} max={104} value={count} onChange={(e) => setCount(Number(e.target.value))} className={cn(selectClass, "w-24")} />
              tréninků za každý den
            </label>
          )}
        </>
      )}

      {templates.length > 0 && (
        <>
          <FieldLabel>Trénink z plánu</FieldLabel>
          <select value={templateId} onChange={(e) => setTemplateId(e.target.value)} className={selectClass}>
            <option value="">Bez plánu</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </>
      )}

      {showMore ? (
        <>
          <FieldLabel>Začátek</FieldLabel>
          <Segmented label="Začátek" value={minute} onChange={setMinute} options={QUICK_MINUTES.map((m) => ({ value: m, label: minutesLabel(cell.hour * 60 + m) }))} />
          <FieldLabel>Délka</FieldLabel>
          <Segmented label="Délka" value={duration} onChange={setDuration} options={[30, 45, 60, 90].map((m) => ({ value: m, label: `${m} min` }))} />
          <FieldLabel>Poznámka</FieldLabel>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Nepovinné" className={selectClass} />
        </>
      ) : (
        <button type="button" onClick={() => setShowMore(true)} className="mt-3 text-sm font-bold text-primary-strong">
          {minutesLabel(startMinute)}–{minutesLabel(startMinute + duration)} · změnit čas, délku nebo přidat poznámku
        </button>
      )}

      <div className="sticky bottom-0 -mx-4 mt-4 border-t border-border bg-surface px-4 pt-3">
        <Button size="xl" disabled={!clientId || pending || (repeat !== "ONCE" && until === "DATE" && !untilDate)} onClick={submit}>
          <Check aria-hidden="true" />
          {clientId ? saveLabel : "Vyber klienta"}
        </Button>
      </div>
    </div>
  );
}

const SHORT_DAYS = ["Po", "Út", "St", "Čt", "Pá", "So", "Ne"];

function normalize(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("cs");
}

const BLOCK_LENGTHS = [
  { value: 1, label: "1 h" },
  { value: 2, label: "2 h" },
  { value: 3, label: "3 h" },
  { value: 0, label: "Celý den" },
];

/** Trenér si hodinu jen označí jako obsazenou — důvod nikoho nezajímá. */
function BlockForm({ cell, pending, onAction }: { cell: TrainerCell; pending: boolean; onAction: (work: () => Promise<CalendarResult>) => void }) {
  const [hours, setHours] = useState(1);
  const [conflicts, setConflicts] = useState(0);
  const startMinute = hours === 0 ? 0 : cell.hour * 60;
  const endMinute = hours === 0 ? 24 * 60 : Math.min(24 * 60, cell.hour * 60 + hours * 60);

  const submit = (cancelOverlapping: boolean) =>
    onAction(async () => {
      const result = await addBlockAction({ ymd: cell.ymd, startMinute, endYmd: cell.ymd, endMinute, reason: null, cancelOverlapping });
      if (!result.ok && result.conflicts) setConflicts(result.conflicts);
      return result;
    });

  return (
    <div className="mt-1">
      <FieldLabel>Na jak dlouho</FieldLabel>
      <Segmented label="Na jak dlouho" value={hours} onChange={(v) => { setHours(v); setConflicts(0); }} options={BLOCK_LENGTHS} />
      <p className="mt-2 text-sm text-muted-foreground">Klienti uvidí jen, že je obsazeno.</p>
      {conflicts > 0 ? (
        <div className="mt-4 rounded-[var(--radius-button)] bg-danger/10 p-3">
          <p className="text-sm font-semibold text-danger">V tu dobu má trénink {conflicts} {conflicts === 1 ? "klient" : "klienti"}. Zrušit jim ho a dát vědět?</p>
          <Button variant="danger" className="mt-2" block disabled={pending} onClick={() => submit(true)}>
            Zrušit tréninky a označit obsazeno
          </Button>
        </div>
      ) : (
        <div className="sticky bottom-0 -mx-4 mt-4 border-t border-border bg-surface px-4 pt-3">
          <Button size="xl" disabled={pending} onClick={() => submit(false)}>
            <Lock aria-hidden="true" /> Obsazeno {hours === 0 ? "celý den" : `${minutesLabel(startMinute)}–${minutesLabel(endMinute)}`}
          </Button>
        </div>
      )}
    </div>
  );
}
