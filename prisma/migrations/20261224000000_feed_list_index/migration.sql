-- 회원 시점 목록(visibility IN 둘 이상) 정렬을 인덱스 순서로 — 글 5천·본문 12KB 실측 30ms → 0.04ms.
CREATE INDEX "Feed_status_hiddenAt_publishedAt_createdAt_visibility_authorId_idx" ON "Feed"("status", "hiddenAt", "publishedAt", "createdAt", "visibility", "authorId");
