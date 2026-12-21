-- 주기 작업의 마지막 성공 시각(재시작해도 이어지는 감시 — lib/background-task).
CREATE TABLE "JobStatus" (
    "name" TEXT NOT NULL PRIMARY KEY,
    "lastSuccessAt" DATETIME NOT NULL
);
