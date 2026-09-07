# Veřejné interaktivní demo

Tato složka je samostatná kopie aplikace určená pouze pro Vercel. Ostrá aplikace
v nadřazené složce se při úpravách dema nemění.

## Chování

- návštěvník nepotřebuje účet ani heslo;
- na vstupu zvolí roli Trenér nebo Klient;
- mezi rolemi lze kdykoliv přepnout v horní liště;
- demo používá pouze ukázková data z `prisma/seed.ts`.

## Nasazení na Vercel

1. Vytvořte pro demo samostatný Git repozitář.
2. Připojte samostatnou Neon/Postgres databázi — nikdy produkční databázi.
3. Ve Vercelu nastavte `DATABASE_URL`, `POSTGRES_URL_NON_POOLING`,
   `DEMO_MODE=true` a vlastní silný `AUTH_SECRET`.
4. Build command ponechte `npm run build`.
