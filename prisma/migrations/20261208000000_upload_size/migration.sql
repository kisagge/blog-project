-- 업로드 저장 크기(바이트) — 회원별 업로드 용량 상한 합산용. 기존 행은 0(백필 없음).
ALTER TABLE "Upload" ADD COLUMN "size" INTEGER NOT NULL DEFAULT 0;
