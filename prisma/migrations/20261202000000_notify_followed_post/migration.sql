-- 팔로우한 회원의 새 글 알림 수신 여부(기본 켬 — 팔로우 자체가 소식을 받겠다는 뜻).
ALTER TABLE "User" ADD COLUMN "notifyOnFollowedPost" BOOLEAN NOT NULL DEFAULT true;
