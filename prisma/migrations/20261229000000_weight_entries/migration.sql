-- 체중 기록(관리자 개인용 /diet): 하루에 하나.
CREATE TABLE "WeightEntry" (
    "date" TEXT NOT NULL PRIMARY KEY,
    "kg" REAL NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
