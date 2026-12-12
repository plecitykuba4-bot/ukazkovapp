import type { Prisma } from "@prisma/client";

/** Volá se ve stejné transakci jako klientova změna série. */
export async function syncWorkoutExerciseToPlan(tx: Prisma.TransactionClient, workoutExerciseId: string, clientId: string) {
  const source = await tx.workoutExercise.findFirst({
    where: { id: workoutExerciseId, workout: { clientId, status: "IN_PROGRESS" } },
    include: { workout: true, targets: { orderBy: { setNumber: "asc" } }, sets: true },
  });
  if (!source?.workout.templateId) return null;

  const candidates = await tx.workoutTemplateExercise.findMany({
    where: { templateId: source.workout.templateId, exerciseId: source.exerciseId, template: { clientId } },
    select: { id: true, sortOrder: true },
  });
  // Při opakování stejného cviku neměníme jinou část plánu naslepo.
  const target = candidates.length === 1 ? candidates[0] : candidates.find((item) => item.sortOrder === source.sortOrder);
  if (!target || source.targets.length === 0) return null;

  await tx.workoutTemplateSet.deleteMany({ where: { templateExerciseId: target.id } });
  await tx.workoutTemplateSet.createMany({
    data: source.targets.map((set, index) => {
      const logged = source.sets.find((entry) => entry.setNumber === set.setNumber);
      return { templateExerciseId: target.id, setNumber: index + 1, reps: logged?.reps ?? set.reps, targetWeight: logged ? logged.weightKg : set.targetWeight };
    }),
  });
  return source.workout.templateId;
}
