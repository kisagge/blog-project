-- 신고 당시 내용 보관: 신고된 댓글·글을 고쳐 관리자 판단을 피하지 못하게(도입 전 신고는 null).
ALTER TABLE "Report" ADD COLUMN "snapshot" TEXT;
