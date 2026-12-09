-- 알림 묶기: 읽지 않은 같은 종류·대상의 알림을 한 행으로(묶음 키·사건 수·행위자 목록).
ALTER TABLE "Notification" ADD COLUMN "groupKey" TEXT;
ALTER TABLE "Notification" ADD COLUMN "count" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Notification" ADD COLUMN "actorIds" TEXT;

-- 읽지 않은 묶음은 받는 사람·묶음 키당 하나 — 동시에 온 사건이 묶음을 두 개 만들지 않게(부분 유일 인덱스,
-- Prisma 스키마로 표현할 수 없어 SQL에만 둔다). 읽으면(readAt) 제약에서 빠져 새 묶음이 시작된다.
CREATE UNIQUE INDEX "Notification_open_group_key" ON "Notification"("userId", "groupKey")
  WHERE "readAt" IS NULL AND "groupKey" IS NOT NULL;
