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
      <style>{`:root { --app-top-offset: 3.5rem; }`}</style>
      <div className="fixed inset-x-0 top-0 z-50 border-b border-primary/50 bg-foreground text-background shadow-sm">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-3 sm:px-5">
          <FlaskConical aria-hidden="true" className="size-5 shrink-0 text-primary" />
          <strong className="mr-auto whitespace-nowrap text-sm sm:text-base">Demo režim</strong>
          <RoleButton role="TRAINER" active={current.role === "TRAINER"} />
          <RoleButton role="CLIENT" active={current.role === "CLIENT"} />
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
          ? "flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-3 font-bold text-primary-foreground"
          : "flex min-h-10 items-center gap-1.5 rounded-lg border border-background/30 px-3 font-semibold hover:bg-background/10"}
      >
        {trainer ? <Dumbbell aria-hidden="true" className="size-4" /> : <UserRound aria-hidden="true" className="size-4" />}
        {trainer ? "Trenér" : "Klient"}
      </button>
    </form>
  );
}
