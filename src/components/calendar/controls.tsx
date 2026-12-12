"use client";

import { cn } from "@/lib/utils";

/** Přepínač ve stylu segmentů (Den / Týden, délka tréninku…). */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("grid gap-1 rounded-[var(--radius-button)] bg-surface-muted p-1", className)} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "min-h-10 rounded-[calc(var(--radius-button)-2px)] px-2 text-sm font-bold transition-colors",
              active ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors", checked ? "bg-primary" : "bg-border")}
    >
      <span className={cn("absolute top-1 size-5 rounded-full bg-white shadow transition-all", checked ? "left-6" : "left-1")} />
    </button>
  );
}

export function Chip({ active, onClick, children, className }: { active?: boolean; onClick?: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "min-h-10 rounded-[var(--radius-button)] border px-3 text-sm font-bold transition-colors",
        active ? "border-foreground! bg-foreground text-background" : "border-border bg-surface hover:border-primary/60!",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function FieldLabel({ children }: { children: React.ReactNode }) {
  return <p className="mb-1.5 mt-4 text-sm font-bold text-muted-foreground first:mt-0">{children}</p>;
}

/** Časy po čtvrthodinách pro výběr od–do. */
export function timeOptions(from = 5 * 60, to = 23 * 60, step = 15) {
  const result: { value: number; label: string }[] = [];
  for (let m = from; m <= to; m += step) result.push({ value: m, label: `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}` });
  return result;
}

export const selectClass =
  "min-h-11 w-full rounded-[var(--radius-button)] border border-border bg-surface px-3 text-base font-semibold text-foreground focus:border-primary! focus:outline-none";
