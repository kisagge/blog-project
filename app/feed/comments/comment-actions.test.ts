import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/site-config", () => ({ guardPublicAccess: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/comment-actor", () => ({ getCommentActor: vi.fn() }));
vi.mock("@/lib/dal", () => ({
  getSession: vi.fn(async () => undefined),
  getViewerRole: vi.fn(async () => "anon"),
}));
vi.mock("@/lib/feed-access", () => ({
  getReadableFeed: vi.fn(),
  getReadableCommentFeed: vi.fn(),
  findCommentFeed: vi.fn(),
}));
vi.mock("@/lib/comments", () => ({
  COMMENT_PAGE_SIZE: 25,
  addComment: vi.fn(async () => ({ ok: true, id: "c-new" })),
  deleteComment: vi.fn(async () => ({ ok: true, parentId: "top-1" })),
  editComment: vi.fn(async () => ({ ok: true, content: "수정" })),
  getFeedComments: vi.fn(async () => ({ items: [], total: 0 })),
  getMoreReplies: vi.fn(async () => ({ nodes: [], cursor: null })),
}));
vi.mock("@/lib/likes", () => ({
  toggleLike: vi.fn(async () => ({ liked: true, count: 1 })),
  getLikeSummary: vi.fn(async () => ({ count: 7, liked: true })),
}));
vi.mock("@/lib/comment-likes", () => ({
  toggleCommentLike: vi.fn(async () => ({ liked: true, count: 1 })),
}));
vi.mock("@/lib/comment-reactions", () => ({
  toggleCommentReaction: vi.fn(async () => ({ count: 1 })),
}));
vi.mock("@/lib/feed-reactions", () => ({
  toggleFeedReaction: vi.fn(async () => ({ count: 1 })),
  getFeedReactionSummary: vi.fn(async () => [
    { emoji: "👍", count: 1, reacted: false },
  ]),
}));
vi.mock("@/lib/notifications", () => ({
  notifyCommentReply: vi.fn(async () => {}),
  notifyFeedComment: vi.fn(async () => {}),
  notifyCommentMention: vi.fn(async () => {}),
}));
vi.mock("@/lib/events", () => ({
  publishComment: vi.fn(),
  publishFeedLike: vi.fn(),
  publishFeedReaction: vi.fn(),
}));

import * as A from "@/app/feed/comments/comment-actions";
import { getCommentActor } from "@/lib/comment-actor";
import { getViewerRole } from "@/lib/dal";
import {
  getReadableFeed,
  getReadableCommentFeed,
  findCommentFeed,
} from "@/lib/feed-access";
import {
  addComment,
  deleteComment,
  editComment,
  getFeedComments,
  getMoreReplies,
} from "@/lib/comments";
import { toggleLike, getLikeSummary } from "@/lib/likes";
import { toggleCommentLike } from "@/lib/comment-likes";
import { toggleCommentReaction } from "@/lib/comment-reactions";
import {
  toggleFeedReaction,
  getFeedReactionSummary,
} from "@/lib/feed-reactions";
import { notifyFeedComment, notifyCommentMention } from "@/lib/notifications";
import { publishComment, publishFeedLike } from "@/lib/events";
import { revalidatePath } from "next/cache";
import { ACTION_LIMITS, TOO_MANY_REQUESTS } from "@/lib/rate-limit";

const actor = vi.mocked(getCommentActor);
const role = vi.mocked(getViewerRole);
const gf = vi.mocked(getReadableFeed);
const gcf = vi.mocked(getReadableCommentFeed);
const fcf = vi.mocked(findCommentFeed);

const DB = { id: "feed-db", slug: "real-slug" };
let uid = 0;
const member = () => ({
  userId: `u${++uid}`,
  nickname: "회원",
  role: "member" as const,
});
const fd = (content: string) => {
  const f = new FormData();
  f.set("content", content);
  return f;
};

beforeEach(() => {
  vi.clearAllMocks();
  actor.mockResolvedValue(member());
  role.mockResolvedValue("anon");
  gf.mockResolvedValue(DB);
  gcf.mockResolvedValue(DB);
  fcf.mockResolvedValue(DB);
});

describe("접근 게이트: 읽을 수 없는 글이면 아무것도 하지 않음", () => {
  beforeEach(() => {
    gf.mockResolvedValue(null);
    gcf.mockResolvedValue(null);
  });

  test("댓글 작성 거부", async () => {
    const r = await A.addCommentAction(
      { feedId: "private-feed", slug: "x" },
      undefined,
      fd("몰래"),
    );
    expect(r).toEqual({ error: "글을 찾을 수 없습니다." });
    expect(addComment).not.toHaveBeenCalled();
  });

  test("댓글 목록(더보기·재동기화)은 빈 페이지", async () => {
    actor.mockResolvedValue(null);
    expect(await A.loadMoreCommentsAction("f", "newest", 0)).toEqual({
      items: [],
      total: 0,
    });
    expect(await A.resyncCommentsAction("f", "newest", 10)).toEqual({
      items: [],
      total: 0,
    });
    expect(getFeedComments).not.toHaveBeenCalled();
    expect(gf).toHaveBeenCalledWith("f", "anon");
  });

  test("답글 더 보기도 빈 결과", async () => {
    actor.mockResolvedValue(null);
    expect(await A.loadMoreRepliesAction("f", "top", "cur")).toEqual({
      nodes: [],
      cursor: null,
    });
    expect(getMoreReplies).not.toHaveBeenCalled();
  });

  test("좋아요·리액션 요약은 빈 값, 토글은 미호출", async () => {
    expect(await A.getLikeSummaryAction("f")).toEqual({
      count: 0,
      liked: false,
    });
    expect(await A.getFeedReactionSummaryAction("f")).toEqual([]);
    await A.toggleLikeAction("f", "x");
    await A.toggleFeedReactionAction("f", "x", "👍");
    await A.toggleCommentLikeAction("c", "f", "x");
    await A.toggleCommentReactionAction("c", "f", "x", "👍");
    expect(getLikeSummary).not.toHaveBeenCalled();
    expect(getFeedReactionSummary).not.toHaveBeenCalled();
    expect(toggleLike).not.toHaveBeenCalled();
    expect(toggleFeedReaction).not.toHaveBeenCalled();
    expect(toggleCommentLike).not.toHaveBeenCalled();
    expect(toggleCommentReaction).not.toHaveBeenCalled();
  });

  test("댓글 수정 거부", async () => {
    expect(await A.editCommentAction("c", "f", "x", "수정")).toEqual({
      error: "글을 찾을 수 없습니다.",
    });
    expect(editComment).not.toHaveBeenCalled();
  });
});

describe("클라이언트가 보낸 feedId·slug 대신 DB 값을 사용", () => {
  test("댓글 작성: 알림 링크·리밸리데이트·실시간 전파가 DB 글 기준", async () => {
    const r = await A.addCommentAction(
      { feedId: "feed-db", slug: "phishing-slug" },
      undefined,
      fd("안녕 @누구"),
    );
    expect(r).toMatchObject({ comment: { id: "c-new" } });
    expect(addComment).toHaveBeenCalledWith(
      expect.objectContaining({ feedId: "feed-db" }),
    );
    expect(vi.mocked(notifyFeedComment).mock.calls[0][0]).toMatchObject({
      slug: "real-slug",
    });
    expect(vi.mocked(notifyCommentMention).mock.calls[0][0]).toMatchObject({
      slug: "real-slug",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/feed/real-slug");
    expect(vi.mocked(publishComment).mock.calls[0][0]).toBe("feed-db");
  });

  test("댓글 좋아요: 댓글이 실제로 속한 글로 전파(다른 글 feedId 무시)", async () => {
    await A.toggleCommentLikeAction("c1", "other-feed", "other-slug");
    expect(gcf).toHaveBeenCalledWith("c1", "member");
    expect(vi.mocked(publishComment).mock.calls[0][0]).toBe("feed-db");
    expect(revalidatePath).toHaveBeenCalledWith("/feed/real-slug");
  });

  test("글 좋아요: DB 글 id로 토글·전파", async () => {
    await A.toggleLikeAction("feed-db", "other-slug");
    expect(toggleLike).toHaveBeenCalledWith("feed-db", expect.any(String));
    expect(publishFeedLike).toHaveBeenCalledWith("feed-db", 1);
    expect(revalidatePath).toHaveBeenCalledWith("/feed/real-slug");
  });

  test("댓글 삭제: 본인 댓글은 글 공개 상태와 무관하게 삭제, 전파는 DB 글로", async () => {
    gcf.mockResolvedValue(null); // 글이 숨김 처리돼도 본인 댓글 삭제는 허용
    expect(
      await A.deleteCommentAction("c1", "other-feed", "other-slug"),
    ).toEqual({ ok: true });
    expect(deleteComment).toHaveBeenCalled();
    // 부모 id도 함께 — 화면에 아직 안 받은 답글이 지워져도 "답글 N개"를 줄이게
    expect(publishComment).toHaveBeenCalledWith("feed-db", {
      kind: "deleted",
      id: "c1",
      parentId: "top-1",
    });
  });
});

describe("요청 제한·인자 정규화", () => {
  test("댓글 작성은 회원별 한도 초과 시 차단", async () => {
    const me = member();
    actor.mockResolvedValue(me);
    const { limit } = ACTION_LIMITS.comment;
    for (let i = 0; i < limit; i++)
      await A.addCommentAction({ feedId: "f", slug: "s" }, undefined, fd("a"));
    expect(
      await A.addCommentAction({ feedId: "f", slug: "s" }, undefined, fd("a")),
    ).toEqual({ error: TOO_MANY_REQUESTS });
    expect(addComment).toHaveBeenCalledTimes(limit);
  });

  test("재동기화 take 상한·sort/skip 정규화", async () => {
    await A.resyncCommentsAction("f", "weird" as never, 1_000_000);
    expect(getFeedComments).toHaveBeenLastCalledWith("feed-db", {
      sort: "popular",
      skip: 0,
      take: 200,
      viewerUserId: expect.any(String),
    });
    await A.loadMoreRepliesAction("f", "top-1", "cur-1");
    expect(getMoreReplies).toHaveBeenLastCalledWith(
      "feed-db",
      "top-1",
      "cur-1",
      expect.any(String),
    );
    await A.loadMoreCommentsAction("f", "newest", -5);
    expect(getFeedComments).toHaveBeenLastCalledWith("feed-db", {
      sort: "newest",
      skip: 0,
      viewerUserId: expect.any(String),
    });
  });
});

describe("반응·수정 요청 한도(회원당)", () => {
  // 토글·수정마다 쓰기 + 캐시 무효화 + 그 글을 보는 모든 뷰어에게 실시간 이벤트가 나가, 한 회원이 연타하면
  // 다른 뷰어 화면이 이벤트로 넘치고 DB 쓰기가 몰렸다.
  test("좋아요·반응은 합쳐서 한도까지만 처리, 넘으면 조용히 무시", async () => {
    actor.mockResolvedValue(member());
    vi.mocked(getReadableFeed).mockResolvedValue({
      id: "feed-db",
      slug: "s",
    } as never);
    vi.mocked(getReadableCommentFeed).mockResolvedValue({
      id: "feed-db",
      slug: "s",
    } as never);
    vi.mocked(toggleLike).mockClear();
    vi.mocked(toggleCommentReaction).mockClear();
    const { limit } = ACTION_LIMITS.react;
    for (let i = 0; i < limit; i++)
      if (i % 2) await A.toggleLikeAction("f", "s");
      else await A.toggleCommentReactionAction("c", "f", "s", "👍");
    await A.toggleLikeAction("f", "s");
    await A.toggleCommentReactionAction("c", "f", "s", "👍");
    expect(
      vi.mocked(toggleLike).mock.calls.length +
        vi.mocked(toggleCommentReaction).mock.calls.length,
    ).toBe(limit);
  });

  test("댓글 수정은 한도를 넘으면 안내", async () => {
    actor.mockResolvedValue(member());
    vi.mocked(getReadableCommentFeed).mockResolvedValue({
      id: "feed-db",
      slug: "s",
    } as never);
    vi.mocked(editComment).mockClear();
    const { limit } = ACTION_LIMITS.commentEdit;
    for (let i = 0; i < limit; i++)
      await A.editCommentAction("c", "f", "s", "내용");
    expect(await A.editCommentAction("c", "f", "s", "내용")).toEqual({
      error: TOO_MANY_REQUESTS,
    });
    expect(editComment).toHaveBeenCalledTimes(limit);
  });

  test("다른 회원의 한도는 따로", async () => {
    vi.mocked(getReadableFeed).mockResolvedValue({
      id: "feed-db",
      slug: "s",
    } as never);
    actor.mockResolvedValue(member());
    vi.mocked(toggleLike).mockClear();
    await A.toggleLikeAction("f", "s");
    expect(toggleLike).toHaveBeenCalledTimes(1);
  });
});
