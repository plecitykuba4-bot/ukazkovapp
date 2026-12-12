-- Datum nákupu je nullable, aby existující karty zůstaly beze změny.
ALTER TABLE "TrainingPass" ADD COLUMN "purchasedAt" DATETIME;

-- Historie jednotlivých použitých vstupů karty.
CREATE TABLE "TrainingPassUsage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "trainingPassId" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "usedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TrainingPassUsage_trainingPassId_fkey" FOREIGN KEY ("trainingPassId") REFERENCES "TrainingPass" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "TrainingPassUsage_trainingPassId_slot_key" ON "TrainingPassUsage"("trainingPassId", "slot");
CREATE INDEX "TrainingPassUsage_trainingPassId_usedAt_idx" ON "TrainingPassUsage"("trainingPassId", "usedAt");
