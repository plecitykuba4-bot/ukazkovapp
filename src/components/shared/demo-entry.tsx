import { Dumbbell, FlaskConical, UserRound } from "lucide-react";
import { demoSwitchRoleAction } from "@/server/actions/dev-switch";

export function DemoEntry({ brand }: { brand?: string }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col justify-center px-5 py-10">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-5 flex size-16 items-center justify-center rounded-[var(--radius-card)] bg-primary">
          <FlaskConical aria-hidden="true" className="size-9 text-primary-foreground" />
        </div>
        <p className="mb-2 font-bold uppercase tracking-[0.18em] text-primary-strong">Interaktivní demo</p>
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">{brand ? `Aplikace pro ${brand}` : "Vyzkoušejte fitness aplikaci"}</h1>
        <p className="mx-auto mt-4 max-w-xl text-lg text-muted-foreground">
          Bez registrace a bez hesla. Zvolte si pohled a projděte si celou aplikaci jako trenér nebo klient.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <RoleCard role="TRAINER" title="Vyzkoušet jako trenér" description="Klienti, tréninkové plány, knihovna cviků, analytika a permanentky." icon={<Dumbbell aria-hidden="true" className="size-8" />} />
        <RoleCard role="CLIENT" title="Vyzkoušet jako klient" description="Dnešní plán, spuštěný trénink, zapisování sérií, pokrok a karta." icon={<UserRound aria-hidden="true" className="size-8" />} />
      </div>
      <p className="mt-6 text-center text-sm text-muted-foreground">Mezi rolemi můžete kdykoliv přepnout v horní liště.</p>
    </main>
  );
}

function RoleCard({ role, title, description, icon }: { role: "TRAINER" | "CLIENT"; title: string; description: string; icon: React.ReactNode }) {
  return (
    <form action={demoSwitchRoleAction.bind(null, role)}>
      <button type="submit" className="group flex h-full min-h-56 w-full flex-col items-start rounded-[var(--radius-card)] border-2 border-border bg-surface p-6 text-left shadow-sm transition hover:-translate-y-1 hover:border-primary hover:shadow-lg">
        <span className="mb-8 flex size-14 items-center justify-center rounded-xl bg-primary text-primary-foreground">{icon}</span>
        <strong className="text-2xl">{title}</strong>
        <span className="mt-3 text-base text-muted-foreground">{description}</span>
        <span className="mt-auto pt-6 font-bold text-primary-strong">Otevřít demo →</span>
      </button>
    </form>
  );
}
