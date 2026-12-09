import { describe, expect, test } from "vitest";
import { nicknameKey, normalizeNickname } from "@/lib/nickname";

const NFD = (s: string) => s.normalize("NFD");

describe("normalizeNickname — 저장·표시용", () => {
  test("앞뒤 공백 제거, 안쪽 공백류는 일반 공백 하나로(HTML에선 여러 칸이 한 칸으로 보임)", () => {
    expect(normalizeNickname("  철수  ")).toBe("철수");
    expect(normalizeNickname("김 　  철수\t")).toBe("김 철수");
  });

  test("보이지 않는 문자 제거: 폭 없는 공백·방향 뒤집기·BOM·소프트 하이픈·한글 채움 문자", () => {
    expect(normalizeNickname("관​리⁠자﻿")).toBe("관리자");
    expect(normalizeNickname("‮자리관")).toBe("자리관"); // 오른쪽→왼쪽 뒤집기 제어
    expect(normalizeNickname("철­ㅤ수ㅤ")).toBe("철수"); // 소프트 하이픈·한글 채움(U+3164)
    expect(normalizeNickname("ᅟᅠﾠ")).toBe("");
  });

  test("분해형 한글(NFD)은 조합형(NFC)으로 — 같은 글자로 보이는 다른 문자열 방지", () => {
    expect(normalizeNickname(NFD("관리자"))).toBe("관리자");
    expect(normalizeNickname(NFD("관리자")).length).toBe(3);
  });

  test("이모지 결합(ZWJ)·이체자 선택자는 보존 — 보이는 모양이 바뀌지 않게", () => {
    expect(normalizeNickname("가족👨‍👩‍👧")).toBe("가족👨‍👩‍👧");
    expect(normalizeNickname("하트❤️")).toBe("하트❤️");
  });

  test("대소문자·전각은 사용자가 쓴 그대로 표시", () => {
    expect(normalizeNickname("Alice")).toBe("Alice");
    expect(normalizeNickname("ＡＢＣ")).toBe("ＡＢＣ");
  });
});

describe("nicknameKey — 중복 비교용", () => {
  test.each([
    ["관리자", "관 리 자"],
    ["관리자", " 관리자 "],
    ["관리자", "관​리자"],
    ["관리자", NFD("관리자")],
    ["Alice", "alice"],
    ["Alice", "ＡＬＩＣＥ"], // 전각
    ["abc123", "ａｂｃ１２３"],
    ["가족👨‍👩‍👧", "가족👨👩👧"], // 결합 문자 차이
    ["하트❤️", "하트❤"],
  ])("%s 와 %s 는 같은 닉네임", (a, b) => {
    expect(nicknameKey(a)).toBe(nicknameKey(b));
  });

  test.each([
    ["철수", "영희"],
    ["alice", "alicea"],
    ["관리자1", "관리자2"],
  ])("%s 와 %s 는 다른 닉네임", (a, b) => {
    expect(nicknameKey(a)).not.toBe(nicknameKey(b));
  });

  test("보이는 글자가 없으면 빈 키", () => {
    expect(nicknameKey("​ ㅤ‍")).toBe("");
  });
});
