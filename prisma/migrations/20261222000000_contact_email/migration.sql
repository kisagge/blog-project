-- 문의 이메일(관리자 설정). 비어 있으면 문의 화면·안내 링크를 숨긴다.
ALTER TABLE "SiteConfig" ADD COLUMN "contactEmail" TEXT NOT NULL DEFAULT '';
