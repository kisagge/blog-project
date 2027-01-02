-- 유입 경로(관리자 통계): 출처 도메인·하루별 첫 방문 수(주소·방문자 정보 없음, 90일 보관).
CREATE TABLE "ReferrerDaily" (
    "day" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "visits" INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY ("day", "host")
);
