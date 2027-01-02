-- 운동 기록(관리자 개인용 /diet): 세트마다 종목·무게·횟수.
CREATE TABLE "WorkoutSet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "date" TEXT NOT NULL,
    "exercise" TEXT NOT NULL,
    "weightKg" REAL NOT NULL,
    "reps" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "WorkoutSet_date_idx" ON "WorkoutSet"("date");
CREATE INDEX "WorkoutSet_exercise_idx" ON "WorkoutSet"("exercise");
