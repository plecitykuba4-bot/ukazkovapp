ALTER TABLE "TrainingPass" ADD COLUMN "purchasedAt" TIMESTAMP(3);

CREATE TABLE "TrainingPassUsage" (
    "id" TEXT NOT NULL,
    "trainingPassId" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "usedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TrainingPassUsage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TrainingPassUsage_trainingPassId_fkey" FOREIGN KEY ("trainingPassId") REFERENCES "TrainingPass"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "TrainingPassUsage_trainingPassId_slot_key" ON "TrainingPassUsage"("trainingPassId", "slot");
CREATE INDEX "TrainingPassUsage_trainingPassId_usedAt_idx" ON "TrainingPassUsage"("trainingPassId", "usedAt");
