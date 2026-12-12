import type { Prisma } from "@prisma/client";

/** Původní soubor zůstává zachovaný; klient dostává vlastní záznam přístupu. */
export async function restoreLegacyMedia(tx: Prisma.TransactionClient, trainerId: string, templateId: string, mediaId: string) {
  const template = await tx.workoutTemplate.findFirst({ where: { id: templateId, trainerId, client: { trainerId } }, select: { clientId: true, exercises: { select: { exerciseId: true } } } });
  if (!template?.clientId) return null;
  const source = await tx.exerciseMedia.findFirst({ where: { id: mediaId, clientId: null, storageKey: { startsWith: "/uploads/exercises/" }, exerciseId: { in: template.exercises.map((item) => item.exerciseId) }, exercise: { trainerId } } });
  if (!source) return null;
  const existing = await tx.exerciseMedia.findFirst({ where: { clientId: template.clientId, exerciseId: source.exerciseId, storageKey: source.storageKey } });
  if (existing) return existing;
  return tx.exerciseMedia.create({ data: { clientId: template.clientId, exerciseId: source.exerciseId, storageKey: source.storageKey, posterKey: source.posterKey, kind: source.kind, sortOrder: source.sortOrder } });
}
