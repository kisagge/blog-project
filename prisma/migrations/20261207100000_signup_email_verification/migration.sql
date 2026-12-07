-- 가입 이메일 인증: 인증 시각(미인증 신청은 승인 대기 목록·승인 대상에서 제외)과 6자리 코드(해시) 저장소.
ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" DATETIME;

-- 도입 전 회원·신청은 인증된 것으로 간주(가입 시각) — 기존 승인 대기 신청이 목록에서 사라지지 않게.
UPDATE "User" SET "emailVerifiedAt" = "createdAt";

CREATE TABLE "EmailVerificationCode" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "EmailVerificationCode_email_idx" ON "EmailVerificationCode"("email");
