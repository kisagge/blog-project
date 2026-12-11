-- 블로그 새 글(관리자 글) 알림: 회원 설정(기본 켬)과 글별 알림 시각(한 번만 보내기).
ALTER TABLE "User" ADD COLUMN "notifyOnSitePost" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Feed" ADD COLUMN "announcedAt" DATETIME;
-- 이미 게시된 관리자 글은 알린 것으로 — 배포하자마자 지난 글 알림이 한꺼번에 나가지 않게.
UPDATE "Feed" SET "announcedAt" = COALESCE("publishedAt", "createdAt")
  WHERE "authorId" IS NULL AND "status" = 'published';
