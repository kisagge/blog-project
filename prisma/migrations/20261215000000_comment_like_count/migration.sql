-- 댓글 좋아요 수를 열로: 예전엔 좋아요 수를 표시·정렬할 때마다 사이트 전체 CommentLike를 집계했다.
-- 좋아요가 추가·삭제될 때(회원 삭제 등 연쇄 삭제 포함) 트리거가 유지한다.
ALTER TABLE "Comment" ADD COLUMN "likeCount" INTEGER NOT NULL DEFAULT 0;

UPDATE "Comment" SET "likeCount" = (
    SELECT COUNT(*) FROM "CommentLike" WHERE "CommentLike"."commentId" = "Comment"."id"
);

CREATE TRIGGER "comment_like_ai" AFTER INSERT ON "CommentLike" BEGIN
    UPDATE "Comment" SET "likeCount" = "likeCount" + 1 WHERE "id" = NEW."commentId";
END;

CREATE TRIGGER "comment_like_ad" AFTER DELETE ON "CommentLike" BEGIN
    UPDATE "Comment" SET "likeCount" = "likeCount" - 1 WHERE "id" = OLD."commentId";
END;

-- 멘션 후보 조회(닉네임 일치)
CREATE INDEX "User_nickname_idx" ON "User"("nickname");
