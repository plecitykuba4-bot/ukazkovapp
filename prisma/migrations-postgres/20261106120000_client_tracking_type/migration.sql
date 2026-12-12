-- Typ měření (váha × opakování / čas) se přesouvá z knihovny cviků na cvik
-- v plánu konkrétního klienta. Dosud se při úpravě plánu přepisoval přímo
-- "Exercise"."trackingType", a tím se změna promítla všem klientům.
ALTER TABLE "WorkoutTemplateExercise" ADD COLUMN "trackingType" TEXT;
ALTER TABLE "WorkoutExercise" ADD COLUMN "trackingType" TEXT;

-- Stávající plány: kde je předepsaná nenulová váha, šlo zjevně o váhu.
-- Jinak převezmeme současnou hodnotu z knihovny cviků.
UPDATE "WorkoutTemplateExercise"
SET "trackingType" = CASE
  WHEN EXISTS (
    SELECT 1 FROM "WorkoutTemplateSet" s
    WHERE s."templateExerciseId" = "WorkoutTemplateExercise"."id"
      AND s."targetWeight" > 0
  ) THEN 'WEIGHT_REPS'
  ELSE (
    SELECT e."trackingType" FROM "Exercise" e
    WHERE e."id" = "WorkoutTemplateExercise"."exerciseId"
  )
END;

-- Historie: odcvičená váha nebo předepsaná váha znamená váhu. Ostatní
-- převezmou typ ze stejného cviku v plánu, ze kterého trénink vznikl.
UPDATE "WorkoutExercise"
SET "trackingType" = CASE
  WHEN EXISTS (
    SELECT 1 FROM "WorkoutSet" s
    WHERE s."workoutExerciseId" = "WorkoutExercise"."id" AND s."weightKg" > 0
  ) OR EXISTS (
    SELECT 1 FROM "WorkoutExerciseTarget" t
    WHERE t."workoutExerciseId" = "WorkoutExercise"."id" AND t."targetWeight" > 0
  ) THEN 'WEIGHT_REPS'
  ELSE COALESCE(
    (
      SELECT te."trackingType" FROM "WorkoutTemplateExercise" te
      JOIN "Workout" w ON w."templateId" = te."templateId"
      WHERE w."id" = "WorkoutExercise"."workoutId"
        AND te."exerciseId" = "WorkoutExercise"."exerciseId"
      ORDER BY te."sortOrder"
      LIMIT 1
    ),
    (
      SELECT e."trackingType" FROM "Exercise" e
      WHERE e."id" = "WorkoutExercise"."exerciseId"
    )
  )
END;
