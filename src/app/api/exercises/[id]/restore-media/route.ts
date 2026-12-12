/** Vypnuto i pro staré otevřené stránky: nelze přiřazovat nepřiřazené soubory. */
export async function POST() {
  return Response.json({ error: "Obnovování starších souborů bylo vypnuto." }, { status: 410 });
}
