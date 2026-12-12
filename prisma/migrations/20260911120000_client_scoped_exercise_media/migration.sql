PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_ExerciseMedia" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "exerciseId" TEXT NOT NULL,
    "clientId" TEXT,
    "kind" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "posterKey" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExerciseMedia_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExerciseMedia_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Historická média nemají uloženého vlastníka klienta. Necháváme je v
-- databázi, ale aplikace je u klientů nezobrazí, dokud je trenér nenahraje
-- znovu do konkrétního klientského tréninku.
INSERT INTO "new_ExerciseMedia" ("id", "exerciseId", "clientId", "kind", "storageKey", "posterKey", "sortOrder", "createdAt")
SELECT "id", "exerciseId", NULL, "kind", "storageKey", "posterKey", "sortOrder", "createdAt"
FROM "ExerciseMedia";

DROP TABLE "ExerciseMedia";
ALTER TABLE "new_ExerciseMedia" RENAME TO "ExerciseMedia";

CREATE INDEX "ExerciseMedia_exerciseId_sortOrder_idx" ON "ExerciseMedia"("exerciseId", "sortOrder");
CREATE INDEX "ExerciseMedia_clientId_exerciseId_sortOrder_idx" ON "ExerciseMedia"("clientId", "exerciseId", "sortOrder");

PRAGMA foreign_keys=ON;
