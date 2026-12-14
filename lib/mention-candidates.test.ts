// 멘션 후보: 각 "@" 뒤 글자로 만들 수 있는 닉네임(접두)만 — 예전엔 "@"가 하나라도 있으면 승인 회원 전체를 읽었다.
import { describe, expect, test } from "vitest";
import { mentionCandidates } from "@/lib/mention-candidates";
import { NICKNAME_MAX } from "@/lib/nickname";

describe("mentionCandidates", () => {
  test("@ 뒤 글자의 접두들(최대 닉네임 길이까지), 중복 없이", () => {
    expect(mentionCandidates("@철수님")).toEqual(["철", "철수", "철수님"]);
    // 두 번째 "@가"의 접두 "가"는 첫 번째와 겹쳐 한 번만
    expect(mentionCandidates("@가@가")).toEqual(["가", "가@", "가@가"]);
  });

  test("닉네임 최대 길이보다 긴 접두는 만들지 않음", () => {
    const c = mentionCandidates("@" + "가".repeat(50));
    expect(Math.max(...c.map((s) => s.length))).toBe(NICKNAME_MAX);
  });

  test("@가 아주 많아도 앞쪽 일부만(후보 수 상한)", () => {
    const c = mentionCandidates(
      Array.from({ length: 500 }, (_, i) => `@n${i}`).join(" "),
    );
    expect(c.length).toBeLessThanOrEqual(50 * NICKNAME_MAX);
  });

  test("@가 없거나 @ 뒤가 비면 후보 없음", () => {
    expect(mentionCandidates("멘션 없음")).toEqual([]);
    expect(mentionCandidates("끝@")).toEqual([]);
  });
});
