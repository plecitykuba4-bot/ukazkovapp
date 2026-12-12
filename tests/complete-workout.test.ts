import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { completeWorkout } from "../src/server/complete-workout";

function fixture() {
  const workout = { id: "workout", name: "Trénink", status: "COMPLETED", startedAt: new Date(), exercises: [{ id: "we", exerciseId: "exercise", trackingType: null as string | null, exercise: { trackingType: "WEIGHT_REPS" }, targets: [{ setNumber: 1, reps: 10, targetWeight: 30 }, { setNumber: 2, reps: 8, targetWeight: 35 }], sets: [] as { setNumber: number; reps: number; weightKg: number }[] }] };
  const tx = {
    workout: { updateMany: vi.fn().mockResolvedValue({ count: 1 }), findFirst: vi.fn().mockResolvedValue(workout), update: vi.fn() },
    workoutSet: { upsert: vi.fn().mockImplementation(async ({ create }) => create) },
    personalRecord: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn() },
    client: { findUnique: vi.fn().mockResolvedValue({ trainer: { userId: "trainer" } }) },
    notification: { create: vi.fn() },
  };
  return { workout, tx, run: () => completeWorkout(tx as unknown as Prisma.TransactionClient, "workout", "client", "Klient") };
}

describe("finishing a workout completes unchecked series", () => {
  it("fills all unchecked series using saved weights and repetitions and updates totals", async () => {
    const { tx, run } = fixture();
    expect(await run()).toBe("workout");
    expect(tx.workoutSet.upsert).toHaveBeenCalledTimes(2);
    expect(tx.workout.update.mock.calls[0][0].data).toMatchObject({ totalSets: 2, totalReps: 18, totalVolumeKg: 580 });
    expect(tx.personalRecord.upsert.mock.calls[0][0].create.bestWeightKg).toBe(35);
  });
  it("preserves checked series with their actual values", async () => {
    const { workout, tx, run } = fixture();
    workout.exercises[0].sets.push({ setNumber: 1, reps: 6, weightKg: 40 });
    await run();
    expect(tx.workoutSet.upsert).toHaveBeenCalledTimes(1);
    expect(tx.workout.update.mock.calls[0][0].data).toMatchObject({ totalSets: 2, totalReps: 14, totalVolumeKg: 520 });
  });
  it("does not recreate a removed series", async () => {
    const { workout, tx, run } = fixture();
    workout.exercises[0].targets.pop();
    await run();
    expect(tx.workoutSet.upsert).toHaveBeenCalledTimes(1);
    expect(tx.workout.update.mock.calls[0][0].data.totalSets).toBe(1);
  });
  it("handles time-based exercises without counting seconds as repetitions", async () => {
    const { workout, tx, run } = fixture();
    workout.exercises[0].exercise.trackingType = "TIME";
    await run();
    expect(tx.workout.update.mock.calls[0][0].data).toMatchObject({ totalSets: 2, totalReps: 0, totalVolumeKg: 0 });
    expect(tx.personalRecord.upsert).not.toHaveBeenCalled();
  });
  it("uses the client's own tracking type instead of the shared library default", async () => {
    const { workout, tx, run } = fixture();
    workout.exercises[0].trackingType = "TIME";
    await run();
    expect(tx.workout.update.mock.calls[0][0].data).toMatchObject({ totalReps: 0, totalVolumeKg: 0 });
    expect(tx.personalRecord.upsert).not.toHaveBeenCalled();
  });
  it("does not create duplicate series or notifications when submitted again", async () => {
    const { tx, run } = fixture();
    tx.workout.updateMany.mockResolvedValue({ count: 0 });
    expect(await run()).toBe("workout");
    expect(tx.workoutSet.upsert).not.toHaveBeenCalled();
    expect(tx.notification.create).not.toHaveBeenCalled();
  });
  it("does not access a different client's workout", async () => {
    const { tx, run } = fixture();
    tx.workout.updateMany.mockResolvedValue({ count: 0 });
    tx.workout.findFirst.mockResolvedValue(null);
    expect(await run()).toBeNull();
    expect(tx.workout.updateMany.mock.calls[0][0].where).toEqual({ id: "workout", clientId: "client", status: "IN_PROGRESS" });
    expect(tx.workoutSet.upsert).not.toHaveBeenCalled();
  });
});
