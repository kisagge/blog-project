import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// vi.hoisted: 팩토리가 import보다 위로 호이스팅되므로 mock 함수도 함께 호이스팅해야 TDZ 회피.
const { sendMail, close, createTransport } = vi.hoisted(() => {
  const sendMail = vi.fn();
  const close = vi.fn();
  return {
    sendMail,
    close,
    createTransport: vi.fn((_opts?: unknown) => ({ sendMail, close })),
  };
});
vi.mock("nodemailer", () => ({ default: { createTransport } }));

import {
  sendPasswordResetCode,
  sendSignupResult,
  sendSignupResults,
  sendTestMail,
  smtpStatus,
} from "@/lib/mailer";

const hadHost = process.env.SMTP_HOST;
beforeEach(() => {
  sendMail.mockReset();
  close.mockClear();
  createTransport.mockClear();
});
afterEach(() => {
  if (hadHost === undefined) delete process.env.SMTP_HOST;
  else process.env.SMTP_HOST = hadHost;
});

describe("mailer", () => {
  test("SMTP 미설정 → console 폴백(전송 안 함·throw 없음)", async () => {
    delete process.env.SMTP_HOST;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(
      sendPasswordResetCode("a@x.com", "123456"),
    ).resolves.toBeUndefined();
    expect(createTransport).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  test("SMTP 설정 → sendMail에 to·subject·코드 전달", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    await sendPasswordResetCode("a@x.com", "654321");
    expect(createTransport).toHaveBeenCalled();
    const arg = sendMail.mock.calls[0][0];
    expect(arg.to).toBe("a@x.com");
    expect(arg.subject).toContain("비밀번호");
    expect(arg.text).toContain("654321");
    // HTML 본문도 함께 전송(브랜드 템플릿) — 코드 포함.
    expect(arg.html).toContain("654321");
    expect(arg.html).toContain("<!doctype html>");
  });
});

describe("sendSignupResult", () => {
  test("SMTP 설정 → 승인·거절 메일 전송", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    await sendSignupResult("a@x.com", "닉", "approved");
    await sendSignupResult("b@x.com", "닉", "rejected");
    expect(sendMail.mock.calls.map((c) => c[0].to)).toEqual([
      "a@x.com",
      "b@x.com",
    ]);
  });

  test("SMTP 미설정 → 콘솔 폴백", async () => {
    delete process.env.SMTP_HOST;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await sendSignupResult("a@x.com", "닉", "approved");
    expect(sendMail).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

describe("smtpStatus", () => {
  test("미설정이면 configured=false", () => {
    expect(smtpStatus({}).configured).toBe(false);
  });

  test("설정 요약: 비밀번호는 있음/없음만, 사용자명은 앞뒤만 보이게 가림", () => {
    const s = smtpStatus({
      SMTP_HOST: "email-smtp.ap-northeast-2.amazonaws.com",
      SMTP_PORT: "465",
      SMTP_SECURE: "true",
      SMTP_USER: "AKIAEXAMPLEUSER1234",
      SMTP_PASS: "super-secret-pass",
      SMTP_FROM: "BY <no-reply@by.test>",
    });
    expect(s).toEqual({
      configured: true,
      host: "email-smtp.ap-northeast-2.amazonaws.com",
      port: 465,
      secure: true,
      user: "AKIA…34",
      hasPassword: true,
      from: "BY <no-reply@by.test>",
    });
    expect(JSON.stringify(s)).not.toContain("super-secret-pass");
    expect(JSON.stringify(s)).not.toContain("EXAMPLEUSER");
  });

  test("기본값: 포트 587·STARTTLS, 사용자 없음, 보내는 주소 기본", () => {
    const s = smtpStatus({ SMTP_HOST: "smtp.x" });
    expect(s).toMatchObject({
      port: 587,
      secure: false,
      user: null,
      hasPassword: false,
    });
    expect(s.from).toContain("no-reply@");
  });
});

describe("sendTestMail", () => {
  test("SMTP 설정 시 지정 주소로 테스트 메일 발송", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    expect(await sendTestMail("ops@x.com")).toEqual({ ok: true });
    const arg = sendMail.mock.calls[0][0];
    expect(arg.to).toBe("ops@x.com");
    expect(arg.subject).toContain("메일 발송 테스트");
  });

  test("미설정이면 보내지 않고 안내", async () => {
    delete process.env.SMTP_HOST;
    expect(await sendTestMail("ops@x.com")).toEqual({
      ok: false,
      error: "SMTP가 설정되지 않았습니다.",
    });
    expect(createTransport).not.toHaveBeenCalled();
  });

  test("발송 실패는 서버 응답 메시지를 그대로(길면 자름) 돌려줌", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    sendMail.mockRejectedValueOnce(
      new Error("Invalid login: 535 Authentication Credentials Invalid"),
    );
    expect(await sendTestMail("ops@x.com")).toEqual({
      ok: false,
      error: "Invalid login: 535 Authentication Credentials Invalid",
    });
    sendMail.mockRejectedValueOnce(new Error("x".repeat(500)));
    const r = await sendTestMail("ops@x.com");
    expect(!r.ok && r.error.length).toBeLessThanOrEqual(201);
  });
});

describe("SMTP 미설정 폴백 로그", () => {
  test("운영(NODE_ENV=production)에선 코드·전체 이메일을 로그에 남기지 않음", async () => {
    delete process.env.SMTP_HOST;
    vi.stubEnv("NODE_ENV", "production");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await sendPasswordResetCode("person@example.com", "482913");
    const line = log.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(line).toContain("SMTP 미설정");
    expect(line).not.toContain("482913");
    expect(line).not.toContain("person@example.com");
    expect(line).toContain("p***@example.com");
    log.mockRestore();
    vi.unstubAllEnvs();
  });

  test("개발에선 그대로 남김(로컬에서 코드 확인용)", async () => {
    delete process.env.SMTP_HOST;
    vi.stubEnv("NODE_ENV", "development");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await sendPasswordResetCode("dev@example.com", "111222");
    expect(log.mock.calls.map((c) => c.join(" ")).join("\n")).toContain(
      "111222",
    );
    log.mockRestore();
    vi.unstubAllEnvs();
  });
});

describe("외부 호출 타임아웃", () => {
  test("SMTP 연결·인사·통신에 시간 제한(기본은 수 분 — 재설정·가입 요청이 매달림)", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    await sendPasswordResetCode("a@x.com", "654321");
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionTimeout: expect.any(Number),
        greetingTimeout: expect.any(Number),
        socketTimeout: expect.any(Number),
      }),
    );
    const opts = (
      createTransport.mock.calls.at(-1) as unknown as [
        { socketTimeout: number },
      ]
    )[0];
    expect(opts.socketTimeout).toBeLessThanOrEqual(30_000);
  });
});

describe("sendSignupResults(일괄 승인)", () => {
  test("연결 하나(pool)로 모두 보내고 끝나면 닫음 — 한 통 실패가 나머지를 막지 않음", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    sendMail.mockImplementation(async (m: { to: string }) => {
      if (m.to === "b@x.com") throw new Error("mailbox full");
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await sendSignupResults(
      ["a@x.com", "b@x.com", "c@x.com"].map((email) => ({
        email,
        nickname: "닉",
        result: "approved" as const,
      })),
    );
    err.mockRestore();
    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(createTransport.mock.calls[0][0]).toMatchObject({ pool: true });
    expect(sendMail.mock.calls.map((c) => c[0].to).sort()).toEqual([
      "a@x.com",
      "b@x.com",
      "c@x.com",
    ]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(res).toEqual({ sent: 2, failed: 1 });
  });

  test("SMTP 미설정 → 콘솔 폴백, 연결 없음", async () => {
    delete process.env.SMTP_HOST;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await sendSignupResults([
      { email: "a@x.com", nickname: "닉", result: "approved" },
    ]);
    expect(createTransport).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
