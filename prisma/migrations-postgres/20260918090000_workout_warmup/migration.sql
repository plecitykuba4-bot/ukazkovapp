ALTER TABLE "WorkoutTemplate" ADD COLUMN "warmupInstructions" TEXT;
ALTER TABLE "Workout" ADD COLUMN "warmupInstructions" TEXT;
ALTER TABLE "Workout" ADD COLUMN "warmupCompletedAt" TIMESTAMP(3);
