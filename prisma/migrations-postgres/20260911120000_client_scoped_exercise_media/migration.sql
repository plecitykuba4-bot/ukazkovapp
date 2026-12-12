ALTER TABLE "ExerciseMedia" ADD COLUMN "clientId" TEXT;

CREATE INDEX "ExerciseMedia_clientId_exerciseId_sortOrder_idx"
ON "ExerciseMedia"("clientId", "exerciseId", "sortOrder");

ALTER TABLE "ExerciseMedia"
ADD CONSTRAINT "ExerciseMedia_clientId_fkey"
FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
