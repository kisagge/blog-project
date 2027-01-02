-- 관리자 글 상단 고정(홈·피드 위, 최대 3개).
ALTER TABLE "Feed" ADD COLUMN "pinnedAt" DATETIME;
