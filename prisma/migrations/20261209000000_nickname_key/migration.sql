-- 닉네임 중복 비교 키(대소문자·전각·공백·보이지 않는 문자 무시). 동시 가입도 DB가 막도록 유일 인덱스.
-- 기존 행은 앱이 기동 시 한 번 채운다(lib/nickname-backfill — 정규화는 SQL로 할 수 없음). 탈퇴 회원은 null.
ALTER TABLE "User" ADD COLUMN "nicknameKey" TEXT;
CREATE UNIQUE INDEX "User_nicknameKey_key" ON "User"("nicknameKey");
