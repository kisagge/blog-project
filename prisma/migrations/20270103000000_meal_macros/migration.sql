-- 식단 기록에 탄수화물·지방(g, 선택 입력 — 기존 기록은 빈 값).
ALTER TABLE "MealEntry" ADD COLUMN "carbsG" REAL;
ALTER TABLE "MealEntry" ADD COLUMN "fatG" REAL;
