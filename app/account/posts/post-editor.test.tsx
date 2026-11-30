import { beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// 서버 액션("use server" → server-only 체인) 격리.
vi.mock("@/app/account/posts/actions", () => ({ submitPost: vi.fn() }));
vi.mock("@/app/account/posts/image-action", () => ({
  uploadPostImage: vi.fn(),
}));

import PostEditor from "@/app/account/posts/post-editor";
import { PNG_1x1 } from "@/test/helpers";
import { uploadPostImage } from "@/app/account/posts/image-action";

beforeEach(() => localStorage.clear());

describe("PostEditor 미리보기", () => {
  test("미리보기 탭이 본문 마크다운을 렌더하고 작성 패널은 숨김", async () => {
    render(<PostEditor />);
    const ta = screen.getByLabelText("본문 (마크다운)");
    fireEvent.change(ta, { target: { value: "# 미리보기제목" } });

    fireEvent.click(screen.getByRole("tab", { name: "미리보기" }));
    // 미리보기 렌더러는 지연 로드(편집기 첫 로드에 KaTeX·하이라이트를 받지 않음)
    expect(
      // 무거운 렌더러(KaTeX·하이라이트) 동적 import — 병렬 실행 부하에서 기본 1초를 넘길 수 있어 넉넉히.
      await screen.findByRole(
        "heading",
        { level: 1, name: "미리보기제목" },
        { timeout: 10_000 },
      ),
    ).toBeInTheDocument();
    // textarea를 담은 작성 패널은 hidden(폼 제출 위해 마운트는 유지)
    expect(document.getElementById("post-panel-write")).toHaveAttribute(
      "hidden",
    );
  });

  test("빈 본문이면 미리보기에 안내 문구", () => {
    render(<PostEditor />);
    fireEvent.click(screen.getByRole("tab", { name: "미리보기" }));
    expect(screen.getByText("미리볼 내용이 없습니다.")).toBeInTheDocument();
  });

  test("마크다운 도움말이 접이식으로 제공된다", () => {
    render(<PostEditor />);
    expect(screen.getByText("마크다운 작성 도움말")).toBeInTheDocument();
  });
});

describe("PostEditor 이미지 업로드", () => {
  test("이미지 첨부 → 업로드 성공 시 본문에 마크다운 삽입", async () => {
    vi.mocked(uploadPostImage).mockResolvedValue({
      url: "/uploads/x.png?w=4&h=2",
    });
    render(<PostEditor />);
    const ta = screen.getByLabelText("본문 (마크다운)") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "앞" } });
    ta.selectionStart = ta.selectionEnd = 1; // 커서를 '앞' 뒤로

    const file = new File([new Uint8Array([1, 2, 3])], "x.png", {
      type: "image/png",
    });
    const input = document.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(uploadPostImage).toHaveBeenCalled());
    await waitFor(() =>
      expect(ta.value).toBe("앞![](/uploads/x.png?w=4&h=2)\n"),
    );
    // 대체 텍스트 입력 유도: 캐럿이 [ ] 안에 놓이고, 상태 영역이 안내
    await waitFor(() => expect(ta.selectionStart).toBe("앞![".length));
    expect(ta.selectionEnd).toBe(ta.selectionStart);
    expect(document.activeElement).toBe(ta);
    expect(screen.getByRole("status")).toHaveTextContent("대체 텍스트");
  });

  test("비이미지 파일은 업로드 호출 없이 오류 표시", async () => {
    vi.mocked(uploadPostImage).mockClear();
    render(<PostEditor />);
    const file = new File(["text"], "a.txt", { type: "text/plain" });
    const input = document.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("jpg/png/webp");
    expect(uploadPostImage).not.toHaveBeenCalled();
  });
});

describe("PostEditor 초안 자동저장", () => {
  const KEY = "byjang-draft:member:new";

  test("타이핑하면 초안이 localStorage에 저장(디바운스)", async () => {
    render(<PostEditor />);
    fireEvent.change(screen.getByLabelText("본문 (마크다운)"), {
      target: { value: "자동저장본문" },
    });
    await waitFor(() => expect(localStorage.getItem(KEY)).not.toBeNull(), {
      timeout: 1500,
    });
    expect(localStorage.getItem(KEY)).toContain("자동저장본문");
  });

  test("저장된 초안이 있으면 복원 배너 → 복원 시 본문 채움", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        savedAt: Date.now(),
        data: { title: "초안제목", content: "초안본문", tags: "" },
      }),
    );
    render(<PostEditor />);
    fireEvent.click(screen.getByRole("button", { name: "복원" }));
    expect(
      (screen.getByLabelText("본문 (마크다운)") as HTMLTextAreaElement).value,
    ).toBe("초안본문");
  });

  test("제출 시 초안 삭제", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        savedAt: Date.now(),
        data: { title: "t", content: "c", tags: "" },
      }),
    );
    const { container } = render(<PostEditor />);
    fireEvent.submit(container.querySelector("form")!);
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe("PostEditor 필드 오류 접근성", () => {
  test("제목·본문 오류가 각 입력의 설명으로 연결", async () => {
    const { submitPost } = await import("@/app/account/posts/actions");
    vi.mocked(submitPost).mockResolvedValue({
      errors: {
        title: ["제목을 입력하세요."],
        content: ["본문을 입력하세요."],
      },
    });
    render(<PostEditor />);
    fireEvent.submit(screen.getByLabelText("제목").closest("form")!);
    await screen.findAllByRole("alert");
    const title = screen.getByLabelText("제목");
    const content = screen.getByLabelText("본문 (마크다운)");
    expect(title).toHaveAttribute("aria-invalid", "true");
    expect(title).toHaveAccessibleDescription("제목을 입력하세요.");
    expect(content).toHaveAttribute("aria-invalid", "true");
    expect(content).toHaveAccessibleDescription("본문을 입력하세요.");
    expect(screen.getByLabelText(/태그/)).toHaveAttribute("name", "tags");
  });
});

describe("PostEditor 업로드 실패 복구", () => {
  test("업로드 요청이 예외로 끝나도 '업로드 중'에 멈추지 않고 오류 안내", async () => {
    vi.mocked(uploadPostImage).mockRejectedValueOnce(new Error("network"));
    render(<PostEditor />);
    const input = document.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File([PNG_1x1], "a.png", { type: "image/png" })] },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "업로드에 실패했습니다",
    );
    expect(input).not.toBeDisabled();
    expect(screen.queryByText("업로드 중…")).toBeNull();
  });
});

describe("PostEditor 탭 키보드", () => {
  test("방향키로 작성↔미리보기 전환, 작성 패널은 숨김으로만(본문 값 유지)", () => {
    render(<PostEditor />);
    fireEvent.change(screen.getByLabelText("본문 (마크다운)"), {
      target: { value: "유지될 본문" },
    });
    const write = screen.getByRole("tab", { name: "작성" });
    expect(write).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(write, { key: "ArrowRight" });
    const preview = screen.getByRole("tab", { name: "미리보기" });
    expect(preview).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(preview);
    expect(document.getElementById("post-panel-write")).toHaveAttribute(
      "hidden",
    );
    fireEvent.keyDown(preview, { key: "Home" });
    expect(write).toHaveAttribute("aria-selected", "true");
    expect(
      (screen.getByLabelText("본문 (마크다운)") as HTMLTextAreaElement).value,
    ).toBe("유지될 본문");
  });
});
