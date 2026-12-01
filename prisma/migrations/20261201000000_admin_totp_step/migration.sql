-- 관리자 2단계 인증 코드 재사용 방지: 마지막으로 로그인에 쓴 TOTP 스텝(30초 단위 카운터).
-- 관리자 시스템 계정 행만 쓰고, 회원 행은 기본값 0 그대로. 로그인은 이 값보다 큰 스텝만 원자적으로 받는다.
ALTER TABLE "User" ADD COLUMN "totpLastStep" INTEGER NOT NULL DEFAULT 0;
