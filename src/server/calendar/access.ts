import "server-only";

import { redirect } from "next/navigation";
import { requireClient, requireUser, type ClientSession, type TrainerSession } from "@/server/auth/guards";

/**
 * Rezervační kalendář se zapíná postupně:
 *   bez nastavení                 jen admin (na svém trenérském a klientském profilu),
 *   CALENDAR_FOR_TRAINERS=true    navíc trenéři — klienti ho zatím nevidí,
 *   CALENDAR_FOR_ALL=true         všichni.
 */
export function calendarEnabledFor(role: string): boolean {
  if (process.env.DEMO_MODE === "true" || process.env.CALENDAR_FOR_ALL === "true" || role === "ADMIN") return true;
  return role === "TRAINER" && process.env.CALENDAR_FOR_TRAINERS === "true";
}

/** Trenérská strana kalendáře: trenér, nebo admin přes svůj trenérský profil. */
export async function requireCalendarTrainer(): Promise<TrainerSession> {
  const user = await requireUser();
  if ((user.role !== "TRAINER" && user.role !== "ADMIN") || !user.trainerId || !calendarEnabledFor(user.role)) redirect("/");
  return user as TrainerSession;
}

/** Klientská strana kalendáře (rezervace). */
export async function requireCalendarClient(): Promise<ClientSession> {
  const client = await requireClient();
  if (!calendarEnabledFor(client.role)) redirect("/");
  return client;
}
