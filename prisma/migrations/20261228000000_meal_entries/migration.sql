-- 식단 기록(관리자 개인용 /diet): 하루·끼니별 음식과 칼로리·단백질.
CREATE TABLE "MealEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "date" TEXT NOT NULL,
    "meal" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kcal" INTEGER NOT NULL,
    "proteinG" REAL NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "MealEntry_date_idx" ON "MealEntry"("date");
CREATE INDEX "MealEntry_name_idx" ON "MealEntry"("name");
