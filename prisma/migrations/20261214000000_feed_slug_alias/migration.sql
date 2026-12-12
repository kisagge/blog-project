-- 글의 옛 주소: 주소(slug)를 바꿔도 옛 링크가 새 주소로 영구 이동하게.
CREATE TABLE "FeedSlugAlias" (
    "slug" TEXT NOT NULL PRIMARY KEY,
    "feedId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FeedSlugAlias_feedId_fkey" FOREIGN KEY ("feedId") REFERENCES "Feed" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "FeedSlugAlias_feedId_idx" ON "FeedSlugAlias"("feedId");
