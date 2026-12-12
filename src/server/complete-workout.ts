import type { Prisma } from "@prisma/client";
import { resolveTrackingType } from "@/lib/enums";

/** Dokončení, doplnění sérií a oznámení tvoří jednu transakci. */
export async function completeWorkout(tx: Prisma.TransactionClient, workoutId: string, clientId: string, clientName: string) {
  const completedAt = new Date();
  // Podmíněný zápis zabrání dvojímu dokončení při opakovaném odeslání.
  const claimed = await tx.workout.updateMany({
    where: { id: workoutId, clientId, status: "IN_PROGRESS" },
    data: { status: "COMPLETED", completedAt },
  });
  const workout = await tx.workout.findFirst({
    where: { id: workoutId, clientId },
    include: { exercises: { include: { targets: true, sets: true, exercise: { select: { trackingType: true } } } } },
  });
  if (!workout) return null;
  if (claimed.count === 0) return workout.status === "COMPLETED" ? workout.id : null;

  let totalSets = 0;
  let totalReps = 0;
  let totalVolumeKg = 0;
  for (const item of workout.exercises) {
    const sets = [...item.sets];
    for (const target of item.targets) {
      if (sets.some((set) => set.setNumber === target.setNumber)) continue;
      // Stejný klíč jako při ručním odškrtnutí; existující výkon nepřepisujeme.
      const set = await tx.workoutSet.upsert({
        where: { workoutExerciseId_setNumber: { workoutExerciseId: item.id, setNumber: target.setNumber } },
        create: { workoutExerciseId: item.id, setNumber: target.setNumber, reps: target.reps, weightKg: target.targetWeight ?? 0, clientKey: `${workout.id}-${item.id}-${target.setNumber}` },
        update: {},
      });
      sets.push(set);
    }
    totalSets += sets.length;
    if (resolveTrackingType(item.trackingType, item.exercise.trackingType) !== "TIME") {
      totalReps += sets.reduce((sum, set) => sum + set.reps, 0);
      totalVolumeKg += sets.reduce((sum, set) => sum + set.reps * set.weightKg, 0);
      const best = sets.filter((set) => set.weightKg > 0).sort((a, b) => b.weightKg - a.weightKg)[0];
      if (best) {
        const previous = await tx.personalRecord.findUnique({ where: { clientId_exerciseId: { clientId, exerciseId: item.exerciseId } } });
        if (!previous || best.weightKg > previous.bestWeightKg) {
          const data = { bestWeightKg: best.weightKg, repsAtBest: best.reps, achievedAt: completedAt };
          await tx.personalRecord.upsert({ where: { clientId_exerciseId: { clientId, exerciseId: item.exerciseId } }, create: { clientId, exerciseId: item.exerciseId, ...data }, update: data });
        }
      }
    }
  }
  await tx.workout.update({ where: { id: workout.id }, data: { totalSets, totalReps, totalVolumeKg: Math.round(totalVolumeKg * 10) / 10, durationSec: Math.max(0, Math.round((completedAt.getTime() - workout.startedAt.getTime()) / 1000)) } });
  const client = await tx.client.findUnique({ where: { id: clientId }, select: { trainer: { select: { userId: true } } } });
  if (client) await tx.notification.create({ data: { userId: client.trainer.userId, type: "WORKOUT_COMPLETED", title: "Dokončený trénink", body: `${clientName} dokončil trénink ${workout.name}.`, linkHref: `/klienti/${clientId}` } });
  return workout.id;
}
