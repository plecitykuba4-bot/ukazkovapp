"use client";

import { useState } from "react";
import Link from "@/components/ui/app-link";
import { ChevronRight, CreditCard, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type CardClient = { id: string; name: string; email: string; total: number; used: number };
const searchable = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("cs");

export function TrainingCardList({ clients }: { clients: CardClient[] }) {
  const [query, setQuery] = useState("");
  const filtered = clients.filter((client) => searchable(`${client.name} ${client.email}`).includes(searchable(query.trim())));
  return <>
    <label className="relative mb-4 block">
      <span className="sr-only">Hledat kartu podle jména nebo e-mailu klienta</span>
      <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-3.5 size-5 text-muted-foreground" />
      <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Hledat klienta…" className="pl-12" />
    </label>
    <p aria-live="polite" className="mb-3 text-sm text-muted-foreground">{filtered.length} z {clients.length} klientů</p>
    {filtered.length === 0 ? <Card className="p-6 text-center text-muted-foreground">Žádná karta neodpovídá hledání „{query}“.</Card> :
      <ul className="flex flex-col gap-3">{filtered.map((client) => <li key={client.id}><Card><Link href={`/karty/${client.id}`} className="flex min-h-touch items-center gap-3 p-4"><span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary-strong"><CreditCard aria-hidden="true" className="size-5" /></span><span className="min-w-0 flex-1"><span className="block text-lg font-bold">{client.name}</span><span className="block text-sm text-muted-foreground">{client.total === 0 ? "Karta není nastavená" : `${client.used} z ${client.total} odcvičeno · ${Math.max(0, client.total - client.used)} zbývá`}</span></span><ChevronRight aria-hidden="true" className="size-5 text-muted-foreground" /></Link></Card></li>)}</ul>}
  </>;
}
