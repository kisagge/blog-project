import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/app/u/mute-actions", () => ({
  muteAction: vi.fn(),
  unmuteAction: vi.fn(),
}));

import MutedList from "@/app/account/muted/muted-list";

const u = (id: string, nickname: string) => ({
  id,
  nickname,
  avatarUrl: null,
  mutedAt: "2026-12-07T00:00:00.000Z",
});

describe("MutedList", () => {
  test("빈 목록 안내", () => {
    render(<MutedList initialUsers={[]} />);
    expect(screen.getByText("숨긴 회원이 없습니다.")).toBeInTheDocument();
  });

  test("서버가 다시 그려 목록이 줄어도(해제 직후) 처음 목록을 유지 — 결과 안내·되돌리기 버튼이 사라지지 않게", () => {
    const { rerender } = render(
      <MutedList initialUsers={[u("a", "가"), u("b", "나")]} />,
    );
    rerender(<MutedList initialUsers={[u("b", "나")]} />);
    expect(screen.getByRole("link", { name: "가" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "숨김 해제" })).toHaveLength(
      2,
    );
  });
});

describe("긴 닉네임", () => {
  test("닉네임 링크는 줄임표로 잘리는 블록(인라인이면 잘리지 않고 버튼 밑으로 넘쳤다)", () => {
    render(
      <MutedList
        initialUsers={[
          {
            id: "u1",
            nickname: "아주긴닉네임아주긴닉네임아주긴닉네임",
            avatarUrl: null,
            mutedAt: new Date().toISOString(),
          },
        ]}
      />,
    );
    expect(screen.getByRole("link", { name: /아주긴닉네임/ })).toHaveClass(
      "block",
      "truncate",
    );
  });
});
