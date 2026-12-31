-- 식단·체중 기록 알림(관리자 개인용 웹 푸시): 종류별 켜기·시각·마지막으로 보낸 날.
CREATE TABLE "DietReminder" (
    "kind" TEXT NOT NULL PRIMARY KEY,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "hour" INTEGER NOT NULL,
    "lastSentDay" TEXT
);
