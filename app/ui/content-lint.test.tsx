import { describe, expect, test, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import ContentLint from "./content-lint";

describe("글 점검 경고(편집기 아래)", () => {
  test("문제 수 요약과 줄별 안내 — 저장을 막지 않는 경고", async () => {
    render(
      <ContentLint value={"# 큰 제목\n\n![](/uploads/a.png)"} delay={0} />,
    );
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "점검: 확인할 곳 2개",
      ),
    );
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items[0]).toContain("1번째 줄");
    expect(items[1]).toContain("대체 텍스트");
  });

  test("문제가 없으면 '확인할 곳 없음'", async () => {
    render(<ContentLint value={"## 소제목\n\n본문"} delay={0} />);
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "점검: 확인할 곳 없음",
      ),
    );
    expect(screen.queryByRole("list")).toBeNull();
  });

  test("링크 점검 함수를 주면(관리자) 없는 글·게시 전 글 링크도 안내", async () => {
    const checkLinks = vi.fn(async () => [
      { slug: "gone", problem: "missing" as const },
      { slug: "soon", problem: "unpublished" as const },
    ]);
    render(
      <ContentLint
        value={"[가기](/feed/gone)\n\n[곧](/feed/soon)"}
        delay={0}
        checkLinks={checkLinks}
      />,
    );
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("확인할 곳 2개"),
    );
    expect(checkLinks).toHaveBeenCalledWith(["gone", "soon"]);
    const text = screen.getByRole("list").textContent;
    expect(text).toContain("없는 글");
    expect(text).toContain("아직 게시되지 않은 글");
  });
});

describe("빈 본문", () => {
  test("아무것도 보이지 않음(점검 문구도 없음)", async () => {
    render(<ContentLint value={"   "} delay={0} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
