-- 푸시 구독에 구독 당시 세션 버전 — 비밀번호 변경·다른 기기 로그아웃 뒤엔 그 구독으로 보내지 않는다.
ALTER TABLE "PushSubscription" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- 기존 구독은 지금 세션 버전으로 채운다(배포만으로 모두의 푸시가 끊기지 않게).
UPDATE "PushSubscription"
SET "sessionVersion" = (SELECT "sessionVersion" FROM "User" WHERE "User"."id" = "PushSubscription"."userId");
