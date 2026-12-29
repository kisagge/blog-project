import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderFeed } from "@/test/render-feed";
import { act } from "react";
import type { CommentNode } from "@/lib/comments";

// useFeedEvent의 콜백을 캡처해 테스트가 가짜 SSE 이벤트를 직접 emit한다(EventSource 불필요).
const evt = vi.hoisted(
  () => ({ cb: undefined }) as { cb?: (e: unknown) => void },
);
vi.mock("../feed-events-context", () => ({
  useFeedEvent: (cb: (e: unknown) => void) => {
    evt.cb = cb;
  },
}));
vi.mock("./comment-actions", () => ({
  deleteCommentAction: vi.fn(),
  loadMoreCommentsAction: vi.fn(),
  resyncCommentsAction: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  addCommentAction: vi.fn(),
  editCommentAction: vi.fn().mockResolvedValue({ ok: true }),
  toggleCommentLikeAction: vi.fn(),
}));
vi.mock("@/app/report/report-button", () => ({
  default: () => <button type="button">신고</button>,
}));

import CommentSection from "./comment-section";

function node(id: string, over: Partial<CommentNode> = {}): CommentNode {
  return {
    id,
    nickname: `유저-${id}`,
    userId: `u-${id}`,
    authorRole: "member",
    content: `내용 ${id}`,
    deleted: false,
    hidden: false,
    edited: false,
    createdAt: "2026-06-19T00:00:00.000Z",
    likeCount: 0,
    liked: false,
    reactions: [],
    replies: [],
    ...over,
  };
}

function renderSection(items: CommentNode[]) {
  return renderFeed(
    <CommentSection
      feedId="f1"
      slug="hello"
      sort="newest"
      canParticipate
      isAdmin={false}
      linkAuthors
      initialItems={items}
      initialTotal={items.length}
    />,
  );
}

function emit(ev: unknown) {
  act(() => evt.cb!(ev));
}

describe("CommentSection 초기 렌더", () => {
  test("총 개수와 댓글 본문 표시", () => {
    renderSection([node("a"), node("b")]);
    expect(screen.getByRole("heading", { name: "댓글 2" })).toBeInTheDocument();
    expect(screen.getByText("내용 a")).toBeInTheDocument();
    expect(screen.getByText("내용 b")).toBeInTheDocument();
  });
});

describe("CommentSection 정렬 세그먼트 토글(접근성)", () => {
  test("role=group + 활성 정렬에 aria-current, href는 ?sort= 갱신", () => {
    renderSection([node("a")]); // sort="newest"로 렌더
    const group = screen.getByRole("group", { name: "댓글 정렬" });
    expect(group).toBeInTheDocument();

    const popular = screen.getByRole("link", { name: "인기순" });
    const newest = screen.getByRole("link", { name: "최신순" });
    // 활성(최신순)만 선택 상태 노출
    expect(newest).toHaveAttribute("aria-current", "true");
    expect(popular).not.toHaveAttribute("aria-current");
    // 정렬 전환 링크는 ?sort= 쿼리만 바꾼다
    expect(popular).toHaveAttribute("href", "/feed/hello?sort=popular");
    expect(newest).toHaveAttribute("href", "/feed/hello?sort=newest");
  });
});

describe("CommentSection 실시간(SSE) 병합", () => {
  test("edited 이벤트 → 본문 갱신", () => {
    renderSection([node("a")]);
    emit({ kind: "edited", id: "a", content: "수정된 내용" });
    expect(screen.getByText("수정된 내용")).toBeInTheDocument();
    expect(screen.queryByText("내용 a")).toBeNull();
  });

  test("deleted 이벤트(답글 없는 상위) → 제거 + 총 개수 감소", () => {
    renderSection([node("a"), node("b")]);
    emit({ kind: "deleted", id: "a" });
    expect(screen.queryByText("내용 a")).toBeNull();
    expect(screen.getByRole("heading", { name: "댓글 1" })).toBeInTheDocument();
  });

  test("created 이벤트(상위) → 새 댓글 추가 + 총 개수 증가", () => {
    renderSection([node("a")]);
    emit({ kind: "created", parentId: null, node: node("c") });
    expect(screen.getByText("내용 c")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "댓글 2" })).toBeInTheDocument();
  });

  test("feedLike 이벤트는 댓글 트리에 영향 없음", () => {
    renderSection([node("a")]);
    emit({ kind: "feedLike", count: 5 });
    expect(screen.getByRole("heading", { name: "댓글 1" })).toBeInTheDocument();
    expect(screen.getByText("내용 a")).toBeInTheDocument();
  });
});

describe("CommentSection 삭제 확인 대화상자", () => {
  // jsdom은 닫힌 <dialog>의 이름을 계산하지 못해, 이름 출처(aria-labelledby → 제목) 연결로 확인.
  test("대화상자 이름이 제목에 연결됨", () => {
    renderSection([node("a")]);
    const dialog = screen
      .getAllByRole("dialog", { hidden: true })
      .find((d) => d.textContent?.includes("삭제할까요"))!;
    const title = document.getElementById(
      dialog.getAttribute("aria-labelledby") ?? "",
    );
    expect(title).toHaveTextContent("댓글을 삭제할까요?");
  });
});

describe("CommentSection 링크로 연 댓글(첫 페이지 밖)", () => {
  // jsdom엔 scrollIntoView가 없다 — 대상 스크롤을 확인할 수 있게 대역으로(테스트가 끝난 뒤 남는 오류 방지)
  const scrolled: string[] = [];
  beforeAll(() => {
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
  });
  afterAll(() => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  // 댓글이 많은 글에서 알림·프로필의 댓글 링크(?c=)가 첫 페이지 밖이면 "찾을 수 없는 댓글"이 떴다.
  // 서버가 그 댓글의 스레드를 따로 넘겨 주면 목록 위에 보여 준다.
  function renderPinned(items: CommentNode[], pinned: CommentNode, total = 40) {
    return renderFeed(
      <CommentSection
        feedId="f1"
        slug="hello"
        sort="popular"
        canParticipate
        isAdmin={false}
        linkAuthors
        initialItems={items}
        initialTotal={total}
        initialPinned={pinned}
        initialHighlightId={pinned.replies[0]?.id ?? pinned.id}
      />,
    );
  }

  test("목록 위 '링크로 연 댓글' 영역에 스레드(상위+답글)를 보여 주고 대상으로 스크롤", async () => {
    renderPinned([node("a")], node("old", { replies: [node("r1")] }));
    const region = screen.getByRole("region", { name: "링크로 연 댓글" });
    expect(region).toHaveTextContent("내용 old");
    expect(region).toHaveTextContent("내용 r1");
    expect(document.getElementById("comment-r1")).not.toBeNull();
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    });
    expect(scrolled).toContain("comment-r1"); // 링크 대상(답글)으로 스크롤
    expect(
      screen.queryByText("삭제되었거나 찾을 수 없는 댓글입니다."),
    ).toBeNull();
  });

  test("더보기로 같은 스레드가 목록에 들어오면 위 영역을 없애 중복 표시하지 않음", async () => {
    const { loadMoreCommentsAction } = await import("./comment-actions");
    vi.mocked(loadMoreCommentsAction).mockResolvedValueOnce({
      items: [node("old", { replies: [node("r1")] })],
      total: 40,
    });
    renderPinned([node("a")], node("old", { replies: [node("r1")] }));
    await act(async () => {
      screen.getByRole("button", { name: "댓글 더보기" }).click();
    });
    expect(screen.queryByRole("region", { name: "링크로 연 댓글" })).toBeNull();
    expect(document.querySelectorAll("#comment-old")).toHaveLength(1);
  });

  test("목록에 이미 있는 스레드의 뒤쪽 답글 링크: 두 번 그리지 않고 목록 쪽 스레드에 그 답글까지 합침", async () => {
    // 목록엔 앞 답글(r1)만 받은 스레드, 링크 스레드엔 뒤쪽 답글(r60)까지
    renderPinned(
      [
        node("old", {
          replies: [node("r1")],
          replyCount: 60,
          replyCursor: "c1",
        }),
      ],
      node("old", {
        replies: [node("r1"), node("r60")],
        replyCount: 60,
        replyCursor: "c60",
      }),
    );
    expect(screen.queryByRole("region", { name: "링크로 연 댓글" })).toBeNull();
    expect(document.querySelectorAll("#comment-old")).toHaveLength(1);
    expect(document.querySelectorAll("#comment-r60")).toHaveLength(1); // 펼쳐져 보임
    // 실시간 이벤트가 와도 읽던 답글이 사라지지 않음
    emit({ kind: "likeCount", id: "r1", count: 3 });
    expect(document.getElementById("comment-r60")).not.toBeNull();
  });

  test("실시간: 고정된 스레드의 새 답글·수정은 반영, 새 상위 댓글은 목록에만", () => {
    renderPinned([node("a")], node("old"));
    emit({ kind: "created", parentId: "old", node: node("r9") });
    emit({ kind: "edited", id: "old", content: "고친 내용" });
    emit({ kind: "created", parentId: null, node: node("top") });
    const region = screen.getByRole("region", { name: "링크로 연 댓글" });
    // 답글은 기본으로 접혀 있다 — 고정 스레드에 붙었는지는 답글 수 버튼으로
    expect(
      within(region).getByRole("button", { name: "답글 1개 보기" }),
    ).toBeInTheDocument();
    expect(region).toHaveTextContent("고친 내용");
    expect(region).not.toHaveTextContent("내용 top");
    expect(document.querySelectorAll("#comment-top")).toHaveLength(1);
  });
});

describe("댓글 삭제 실패", () => {
  test("서버가 거절하면(요청 한도 등) 댓글을 되돌리고 오류로 안내 — '삭제되었습니다'라고 하지 않음", async () => {
    const { deleteCommentAction } =
      await import("@/app/feed/comments/comment-actions");
    vi.mocked(deleteCommentAction).mockResolvedValueOnce({
      error: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
    });
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute("open");
    };
    renderFeed(
      <CommentSection
        feedId="f1"
        slug="hello"
        sort="newest"
        canParticipate
        actorUserId="u1"
        isAdmin={false}
        linkAuthors
        initialItems={[node("mine", { userId: "u1" })]}
        initialTotal={1}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^삭제/ }));
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "삭제" }).at(-1)!);
    });
    expect(screen.getByText("내용 mine")).toBeInTheDocument();
    expect(screen.queryByText("댓글이 삭제되었습니다.")).toBeNull();
    expect(await screen.findByText(/요청이 너무 많습니다/)).toBeInTheDocument();
  });
});

describe("차단 관계의 댓글 입력", () => {
  test("내가 차단한 작성자의 글: 입력창 대신 해제 안내, 답글 버튼도 없음", () => {
    renderFeed(
      <CommentSection
        feedId="f1"
        slug="hello"
        sort="newest"
        canParticipate
        actorUserId="u1"
        isAdmin={false}
        linkAuthors
        initialItems={[node("a")]}
        initialTotal={1}
        postBlock="by-me"
        postAuthorId="author1"
      />,
    );
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(
      screen.getByText(/차단한 회원의 글에는 댓글을 달 수 없습니다/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /프로필/ })).toHaveAttribute(
      "href",
      "/u/author1",
    );
    expect(screen.queryByRole("button", { name: "답글" })).toBeNull();
  });

  test("나를 차단한 작성자의 글: 일반 문구만", () => {
    renderFeed(
      <CommentSection
        feedId="f1"
        slug="hello"
        sort="newest"
        canParticipate
        actorUserId="u1"
        isAdmin={false}
        linkAuthors
        initialItems={[]}
        initialTotal={0}
        postBlock="by-them"
      />,
    );
    expect(
      screen.getByText("이 글에는 댓글을 달 수 없습니다."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/차단/)).toBeNull();
  });

  test("다른 글에서도 차단 관계인 회원의 댓글엔 답글 버튼이 없음(다른 댓글엔 있음)", () => {
    renderFeed(
      <CommentSection
        feedId="f1"
        slug="hello"
        sort="newest"
        canParticipate
        actorUserId="u1"
        isAdmin={false}
        linkAuthors
        initialItems={[
          node("x", { userId: "blocked-user" }),
          node("y", { userId: "someone" }),
        ]}
        initialTotal={2}
        blockedUserIds={["blocked-user"]}
      />,
    );
    expect(screen.getAllByRole("button", { name: "답글" })).toHaveLength(1);
  });

  test("답글 토글은 펼침 상태를 알린다(aria-expanded)", () => {
    renderSection([node("z")]);
    const btn = screen.getByRole("button", { name: "답글" });
    expect(btn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "true");
  });
});
