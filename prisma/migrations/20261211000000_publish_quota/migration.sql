-- 회원 하루 게시 수(사건 기록). 글을 지워도 줄지 않아 "지우고 다시 올리기"로 하루 한도를 우회하지 못하게.
CREATE TABLE "PublishQuota" (
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY ("userId", "day")
);
