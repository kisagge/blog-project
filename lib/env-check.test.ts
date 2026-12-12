import { describe, expect, test } from "vitest";
import {
  adminPasswordWarnings,
  productionSecretProblems,
} from "@/lib/env-check";

const good = {
  SESSION_SECRET: "x".repeat(44),
  ADMIN_PASSWORD: "a-real-password",
};

describe("productionSecretProblems", () => {
  test("정상 값이면 문제 없음", () => {
    expect(productionSecretProblems(good)).toEqual([]);
  });

  test("세션 키: 없음·짧음·예시값(저장소에 공개된 값 → 관리자 세션 위조 가능)", () => {
    for (const SESSION_SECRET of [
      undefined,
      "short",
      "generate-with-openssl-rand-base64-32",
    ])
      expect(
        productionSecretProblems({ ...good, SESSION_SECRET }),
      ).toHaveLength(1);
  });

  test("관리자 비밀번호: 없음·예시값", () => {
    for (const ADMIN_PASSWORD of [undefined, "", "change-me"])
      expect(
        productionSecretProblems({ ...good, ADMIN_PASSWORD }),
      ).toHaveLength(1);
  });

  test("문제 설명에 값 자체는 담지 않음(로그 유출 방지)", () => {
    const msgs = productionSecretProblems({
      SESSION_SECRET: "leaky",
      ADMIN_PASSWORD: "change-me",
    });
    expect(msgs.join(" ")).not.toContain("leaky");
  });
});

describe("adminPasswordWarnings(기동은 막지 않고 경고만)", () => {
  // 운영 비밀번호를 볼 수 없어 기동을 막으면 배포가 실패할 수 있다 — 로그·관리자 설정에 경고로.
  test("2단계 인증 없이 16자 미만이면 경고", () => {
    expect(
      adminPasswordWarnings({ ADMIN_PASSWORD: "short-pass" }),
    ).toHaveLength(1);
    expect(adminPasswordWarnings({ ADMIN_PASSWORD: "short-pass" })[0]).toMatch(
      /16자/,
    );
  });
  test("16자 이상이거나 2단계 인증(TOTP)이 켜져 있으면 경고 없음", () => {
    expect(adminPasswordWarnings({ ADMIN_PASSWORD: "x".repeat(16) })).toEqual(
      [],
    );
    expect(
      adminPasswordWarnings({
        ADMIN_PASSWORD: "short",
        ADMIN_TOTP_SECRET: "JBSWY3DPEHPK3PXP",
      }),
    ).toEqual([]);
  });
  test("경고 문구에 비밀번호 값을 담지 않음(로그 유출 방지)", () => {
    expect(
      adminPasswordWarnings({ ADMIN_PASSWORD: "hunter2" }).join(""),
    ).not.toContain("hunter2");
  });
});
