import "server-only";
import { cookies } from "next/headers";

/** Přizpůsobení z kvízu na rovenixa.com: název firmy, barva a zapnuté části. */
export type Rvx = { name: string; color: string; mods: string[] };
export const ALL_MODS = ["terminy", "pokrok", "karty"] as const;

export async function getRvx(): Promise<Rvx | null> {
  const raw = (await cookies()).get("rvx")?.value;
  if (!raw) return null;
  try {
    const j = JSON.parse(decodeURIComponent(raw));
    const color = /^#[0-9a-f]{6}$/i.test(j.c) ? j.c : "";
    return {
      name: String(j.n || "").slice(0, 60),
      color,
      mods: Array.isArray(j.m) ? j.m.filter((x: unknown) => (ALL_MODS as readonly string[]).includes(String(x))) : [...ALL_MODS],
    };
  } catch {
    return null;
  }
}

export const hasMod = (r: Rvx | null, m: string) => !r || r.mods.includes(m);

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (v: number[]) => "#" + v.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");
const mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
const lum = (h: string) => { const [r, g, b] = rgb(h).map((v) => v / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

/** CSS, který přebarví celou aplikaci (světlý i tmavý režim). */
export function themeCss(color: string): string {
  const fg = lum(color) > 0.45 ? "#10130d" : "#ffffff";
  const strong = lum(color) > 0.45 ? mix(color, "#000000", 0.45) : color;
  const dark = lum(color) < 0.3 ? mix(color, "#ffffff", 0.35) : color;
  return `:root{--primary:${color};--primary-hover:${mix(color, "#000000", 0.12)};--primary-foreground:${fg};--primary-strong:${strong};--ring:${mix(color, "#000000", 0.1)};--success:${color}}`
    + `.dark{--primary:${dark};--primary-hover:${mix(dark, "#ffffff", 0.2)};--primary-foreground:${lum(dark) > 0.45 ? "#0a0c09" : "#ffffff"};--primary-strong:${dark};--ring:${dark};--success:${dark}}`;
}
