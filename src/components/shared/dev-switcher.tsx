import { Dumbbell, FlaskConical, UserRound } from "lucide-react";
import { demoSwitchRoleAction } from "@/server/actions/dev-switch";
import { isDevSwitchEnabled } from "@/server/dev-switch";
import { getSessionUser } from "@/server/auth/session";

export async function DevSwitcher() {
  if (!isDevSwitchEnabled()) return null;
  const current = await getSessionUser();
  if (!current) return null;

  return (
    <>
      <style>{`:root { --app-top-offset: 3.25rem; }`}</style>
      <div className="fixed inset-x-0 top-0 z-50 border-b border-border bg-background/90 backdrop-blur-xl">
        <div className="mx-auto flex h-[3.25rem] max-w-5xl items-center gap-2 px-3 sm:px-5">
          <FlaskConical aria-hidden="true" className="size-4 shrink-0 text-primary-strong" />
          <strong className="mr-auto whitespace-nowrap text-sm font-semibold text-muted-foreground">Ukázka</strong>
          <div className="flex gap-1 rounded-full bg-surface-muted p-1">
            <RoleButton role="TRAINER" active={current.role === "TRAINER"} />
            <RoleButton role="CLIENT" active={current.role === "CLIENT"} />
          </div>
        </div>
      </div>
    </>
  );
}

function RoleButton({ role, active }: { role: "TRAINER" | "CLIENT"; active: boolean }) {
  const trainer = role === "TRAINER";
  return (
    <form action={demoSwitchRoleAction.bind(null, role)}>
      <button
        type="submit"
        disabled={active}
        aria-current={active ? "true" : undefined}
        className={active
          ? "flex min-h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm"
          : "flex min-h-9 items-center gap-1.5 rounded-full px-4 text-sm font-semibold text-muted-foreground hover:text-foreground"}
      >
        {trainer ? <Dumbbell aria-hidden="true" className="size-4" /> : <UserRound aria-hidden="true" className="size-4" />}
        {trainer ? "Trenér" : "Klient"}
      </button>
    </form>
  );
}
