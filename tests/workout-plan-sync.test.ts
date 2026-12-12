import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { syncWorkoutExerciseToPlan } from "../src/server/workout-plan-sync";

function fixture(targets = [1, 2, 3, 4]) {
  const source = { exerciseId: "exercise", sortOrder: 0, workout: { templateId: "plan" }, targets: targets.map((setNumber) => ({ setNumber, reps: 10, targetWeight: 20 })), sets: [{ setNumber: 1, weightKg: 35, reps: 8 }] };
  const tx = {
    workoutExercise: { findFirst: vi.fn().mockResolvedValue(source) },
    workoutTemplateExercise: { findMany: vi.fn().mockResolvedValue([{ id: "plan-exercise", sortOrder: 0 }]) },
    workoutTemplateSet: { deleteMany: vi.fn(), createMany: vi.fn() },
  };
  return { source, tx, run: () => syncWorkoutExerciseToPlan(tx as unknown as Prisma.TransactionClient, "workout-exercise", "client") };
}

describe("client series are saved directly to their plan", () => {
  it("persists four series with actual logged weights and unchanged unlogged targets", async () => {
    const { tx, run } = fixture();
    expect(await run()).toBe("plan");
    const data = tx.workoutTemplateSet.createMany.mock.calls[0][0].data;
    expect(data).toHaveLength(4);
    expect(data[0]).toMatchObject({ reps: 8, targetWeight: 35 });
    expect(data[3]).toMatchObject({ setNumber: 4, reps: 10, targetWeight: 20 });
  });
  it("removes deleted series and renumbers the remaining plan", async () => {
    const { tx, run } = fixture([1, 3]);
    await run();
    expect(tx.workoutTemplateSet.createMany.mock.calls[0][0].data.map((s: { setNumber: number }) => s.setNumber)).toEqual([1, 2]);
  });
  it("keeps zero weight and zero reps instead of falling back to the original target", async () => {
    const { source, tx, run } = fixture();
    source.sets[0] = { setNumber: 1, weightKg: 0, reps: 0 };
    await run();
    expect(tx.workoutTemplateSet.createMany.mock.calls[0][0].data[0]).toMatchObject({ reps: 0, targetWeight: 0 });
  });
  it("scopes both workout and template access to the authenticated client", async () => {
    const { tx, run } = fixture();
    await run();
    expect(tx.workoutExercise.findFirst.mock.calls[0][0].where.workout).toEqual({ clientId: "client", status: "IN_PROGRESS" });
    expect(tx.workoutTemplateExercise.findMany.mock.calls[0][0].where.template).toEqual({ clientId: "client" });
  });
  it("does not change another client's plan or a deleted exercise", async () => {
    const { tx, run } = fixture();
    tx.workoutTemplateExercise.findMany.mockResolvedValue([]);
    expect(await run()).toBeNull();
    expect(tx.workoutTemplateSet.deleteMany).not.toHaveBeenCalled();
  });
});
