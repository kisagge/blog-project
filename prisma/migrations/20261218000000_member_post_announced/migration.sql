-- 회원 글도 팔로워 새 글 알림을 보낸 시각을 announcedAt에 남긴다(게시 취소 뒤 다시 게시해도 또 알리지 않게).
-- 이미 게시된 회원 글은 그때 알림이 나갔으므로 게시 시각으로 채운다(데이터만 — 스키마 변경 없음).
UPDATE "Feed"
SET "announcedAt" = COALESCE("publishedAt", "createdAt")
WHERE "authorId" IS NOT NULL AND "status" = 'published' AND "announcedAt" IS NULL;
