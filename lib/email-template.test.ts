import { describe, expect, test } from "vitest";
import {
  passwordResetEmail,
  signupApprovedEmail,
  signupRejectedEmail,
  passwordChangedEmail,
  smtpTestEmail,
  signupVerificationEmail,
} from "@/lib/email-template";
import { SITE_NAME } from "@/lib/share";

describe("passwordResetEmail", () => {
  const m = passwordResetEmail("123456");

  test("subject·text·html 반환", () => {
    expect(m.subject).toContain("비밀번호");
    expect(typeof m.text).toBe("string");
    expect(typeof m.html).toBe("string");
  });

  test("text 폴백에 코드·만료 안내 포함", () => {
    expect(m.text).toContain("123456");
    expect(m.text).toContain("3분");
  });

  test("html은 완전한 문서 + 코드·만료·브랜드 포함", () => {
    expect(m.html).toContain("<!doctype html>");
    expect(m.html).toContain("<table");
    expect(m.html).toContain("123456");
    expect(m.html).toContain("3분");
    expect(m.html).toContain(SITE_NAME);
  });

  test("코드 위치에 정확히 입력값이 들어감", () => {
    expect(passwordResetEmail("000777").html).toContain("000777");
  });
});

describe("가입 결과 메일", () => {
  test("승인: 닉네임·로그인 링크, 텍스트 폴백 포함", () => {
    const m = signupApprovedEmail("새회원");
    expect(m.subject).toContain("승인");
    expect(m.text).toContain("새회원");
    expect(m.text).toContain("/signin");
    expect(m.html).toContain("<!doctype html>");
    expect(m.html).toContain("/signin");
  });

  test("거절: 재신청 안내, 거절 사유는 담지 않음(신청자 비노출 정책)", () => {
    const m = signupRejectedEmail("새회원");
    expect(m.subject).toContain("가입");
    expect(m.text).toContain("다시 신청");
    expect(m.text).toContain("/signup");
  });

  test("닉네임은 HTML 이스케이프(사용자 입력이 메일 마크업을 바꾸지 못하게)", () => {
    const m = signupApprovedEmail('<a href="x">악성</a>');
    expect(m.html).not.toContain('<a href="x">');
    expect(m.html).toContain("&lt;a href=&quot;x&quot;&gt;");
  });
});

describe("passwordChangedEmail", () => {
  test("변경 안내 + 본인이 아니면 재설정하라는 안내(재설정 링크), 닉네임 이스케이프", () => {
    const m = passwordChangedEmail("<b>닉</b>");
    expect(m.subject).toContain("비밀번호가 변경");
    expect(m.text).toContain("/forgot-password");
    expect(m.html).toContain("&lt;b&gt;닉&lt;/b&gt;");
    expect(m.html).not.toContain("<b>닉</b>");
  });
});

describe("smtpTestEmail", () => {
  test("발송 테스트 안내(제목에 사이트명), 텍스트·HTML 모두", () => {
    const m = smtpTestEmail();
    expect(m.subject).toBe(`[${SITE_NAME}] 메일 발송 테스트`);
    expect(m.text).toContain("관리자 설정에서 보낸 테스트 메일");
    expect(m.html).toContain("<!doctype html>");
  });
});

describe("signupVerificationEmail", () => {
  test("6자리 코드·유효시간, 본인이 신청하지 않았으면 무시 안내", () => {
    const m = signupVerificationEmail("123456");
    expect(m.subject).toBe(`[${SITE_NAME}] 가입 이메일 인증 코드`);
    expect(m.text).toContain("123456");
    expect(m.text).toContain("10분");
    expect(m.html).toContain("123456");
    expect(m.text).toContain("신청하지 않았다면");
  });
});

describe("가입 거절 메일의 문의 안내", () => {
  test("문의 이메일이 있으면 본문(텍스트·HTML)에 함께, 없으면 문의 줄 없음", () => {
    const m = signupRejectedEmail("새회원", "help@example.com");
    expect(m.text).toContain("help@example.com");
    expect(m.html).toContain("mailto:help@example.com");
    const n = signupRejectedEmail("새회원");
    expect(n.text).not.toContain("문의");
  });
  test("문의 이메일도 HTML 이스케이프", () => {
    expect(signupRejectedEmail("a", 'x"<b>@example.com').html).not.toContain(
      "<b>",
    );
  });
});
