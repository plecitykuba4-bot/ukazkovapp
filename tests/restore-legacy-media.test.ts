import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { restoreLegacyMedia } from "../src/server/restore-legacy-media";

function fixture() {
  const source = { exerciseId: "exercise", storageKey: "/uploads/exercises/original.jpg", posterKey: null, kind: "IMAGE", sortOrder: 0 };
  const tx = { workoutTemplate: { findFirst: vi.fn().mockResolvedValue({ clientId: "client", exercises: [{ exerciseId: "exercise" }] }) }, exerciseMedia: { findFirst: vi.fn().mockResolvedValueOnce(source).mockResolvedValueOnce(null), create: vi.fn().mockResolvedValue({ id: "restored" }) } };
  return { tx, run: () => restoreLegacyMedia(tx as unknown as Prisma.TransactionClient, "trainer", "template", "legacy") };
}

describe("restore private legacy media", () => {
  it("creates access for the selected client without changing the original", async () => {
    const { tx, run } = fixture();
    await run();
    expect(tx.exerciseMedia.create.mock.calls[0][0].data).toMatchObject({ clientId: "client", exerciseId: "exercise", storageKey: "/uploads/exercises/original.jpg" });
  });
  it("does not grant access through a foreign trainer's plan", async () => {
    const { tx, run } = fixture();
    tx.workoutTemplate.findFirst.mockResolvedValue(null);
    expect(await run()).toBeNull();
    expect(tx.exerciseMedia.create).not.toHaveBeenCalled();
    expect(tx.workoutTemplate.findFirst.mock.calls[0][0].where).toEqual({ id: "template", trainerId: "trainer", client: { trainerId: "trainer" } });
  });
  it("restricts the source to legacy media of exercises in the owned plan", async () => {
    const { tx, run } = fixture();
    await run();
    expect(tx.exerciseMedia.findFirst.mock.calls[0][0].where).toMatchObject({ clientId: null, exerciseId: { in: ["exercise"] }, exercise: { trainerId: "trainer" } });
  });
  it("is idempotent when a photo has already been restored", async () => {
    const { tx, run } = fixture();
    tx.exerciseMedia.findFirst.mockReset().mockResolvedValueOnce({ exerciseId: "exercise", storageKey: "/uploads/exercises/original.jpg" }).mockResolvedValueOnce({ id: "existing" });
    expect(await run()).toEqual({ id: "existing" });
    expect(tx.exerciseMedia.create).not.toHaveBeenCalled();
  });
});
