import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { saveTrainingPass } from "../src/server/training-pass";

function fixture() {
  const current = { id: "pass", totalSessions: 10, usedSessions: 10, purchasedAt: new Date("2026-10-01T10:00:00Z"), createdAt: new Date("2026-10-01T10:00:00Z") };
  const input = { clientId: "client", trainerId: "trainer", totalSessions: 10, purchasedAt: new Date("2026-10-21T10:00:00Z") as Date | null };
  const tx = { client: { findFirst: vi.fn().mockResolvedValue({ id: "client" }) }, trainingPass: { findUnique: vi.fn().mockResolvedValue(current), create: vi.fn(), update: vi.fn() }, trainingPassUsage: { deleteMany: vi.fn() } };
  return { current, input, tx, run: () => saveTrainingPass(tx as unknown as Prisma.TransactionClient, input) };
}

describe("renew training cards", () => {
  it("starts another ten-session package at zero and clears the old ticks", async () => {
    const { tx, run } = fixture();
    await run();
    expect(tx.trainingPass.update.mock.calls[0][0].data).toMatchObject({ totalSessions: 10, usedSessions: 0 });
    expect(tx.trainingPassUsage.deleteMany.mock.calls[0][0].where).toEqual({ trainingPassId: "pass" });
  });
  it("renews an exhausted card even when the purchase date is unchanged", async () => {
    const { current, input, tx, run } = fixture();
    input.purchasedAt = current.purchasedAt;
    await run();
    expect(tx.trainingPass.update.mock.calls[0][0].data.usedSessions).toBe(0);
  });
  it("resets a partially used card even when the settings are unchanged", async () => {
    const { current, input, tx, run } = fixture();
    current.usedSessions = 4;
    input.purchasedAt = current.purchasedAt;
    await run();
    expect(tx.trainingPass.update.mock.calls[0][0].data.usedSessions).toBe(0);
  });
  it("uses the supplied purchase date for the fresh package", async () => {
    const { current, input, tx, run } = fixture();
    current.usedSessions = 4;
    input.purchasedAt = current.purchasedAt;
    await run();
    expect(tx.trainingPass.update.mock.calls[0][0].data.usedSessions).toBe(0);
    expect(tx.trainingPass.update.mock.calls[0][0].data.purchasedAt).toEqual(current.purchasedAt);
  });
  it("starts a fresh card when a new purchase date is entered", async () => {
    const { current, tx, run } = fixture();
    current.usedSessions = 4;
    await run();
    expect(tx.trainingPass.update.mock.calls[0][0].data.usedSessions).toBe(0);
  });
  it("creates the requested number of fresh slots when the package size changes", async () => {
    const { current, input, tx, run } = fixture();
    current.usedSessions = 4;
    input.purchasedAt = current.purchasedAt;
    input.totalSessions = 15;
    await run();
    expect(tx.trainingPass.update.mock.calls[0][0].data).toMatchObject({ usedSessions: 0, totalSessions: 15 });
  });
  it("does not update a client belonging to another trainer", async () => {
    const { tx, run } = fixture();
    tx.client.findFirst.mockResolvedValue(null);
    expect(await run()).toBe(false);
    expect(tx.trainingPass.update).not.toHaveBeenCalled();
    expect(tx.client.findFirst.mock.calls[0][0].where).toEqual({ id: "client", trainerId: "trainer" });
  });
});
