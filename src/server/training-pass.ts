import type { Prisma } from "@prisma/client";

export async function saveTrainingPass(tx: Prisma.TransactionClient, input: { clientId: string; trainerId: string; totalSessions: number; purchasedAt: Date | null }) {
  const client = await tx.client.findFirst({ where: { id: input.clientId, trainerId: input.trainerId }, select: { id: true } });
  if (!client) return false;
  const current = await tx.trainingPass.findUnique({ where: { clientId: input.clientId } });
  const now = new Date();
  if (!current) {
    await tx.trainingPass.create({ data: { clientId: input.clientId, totalSessions: input.totalSessions, usedSessions: 0, purchasedAt: input.purchasedAt ?? now } });
    return true;
  }
  await tx.trainingPass.update({ where: { id: current.id }, data: {
    totalSessions: input.totalSessions,
    usedSessions: 0,
    purchasedAt: input.purchasedAt ?? now,
  } });
  // Staré fajfky a jejich data nepatří do nově zaplaceného balíčku.
  await tx.trainingPassUsage.deleteMany({ where: { trainingPassId: current.id } });
  return true;
}
