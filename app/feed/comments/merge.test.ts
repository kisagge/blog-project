import { describe, expect, test } from "vitest";
import type { CommentNode } from "@/lib/comments";
import {
  applyCreated,
  applyDeleted,
  applyEdited,
  applyLikeCount,
  applyReaction,
  appendLoaded,
  applyMoreReplies,
  keepLoadedReplies,
  unpinIfLoaded,
} from "./merge";

function node(id: string, replies: CommentNode[] = []): CommentNode {
  return {
    id,
    nickname: "n",
    userId: "u",
    authorRole: "member",
    content: `c-${id}`,
    deleted: false,
    hidden: false,
    edited: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    likeCount: 0,
    liked: false,
    reactions: [],
    replies,
  };
}

describe("applyCreated", () => {
  test("상위 댓글은 맨 앞에 추가하고 total+1", () => {
    const r = applyCreated([node("a")], 1, null, node("b"));
    expect(r.items.map((c) => c.id)).toEqual(["b", "a"]);
    expect(r.total).toBe(2);
  });

  test("대댓글은 부모 아래에 추가, total 불변", () => {
    const r = applyCreated([node("a")], 1, "a", node("a1"));
    expect(r.items[0].replies.map((c) => c.id)).toEqual(["a1"]);
    expect(r.total).toBe(1);
  });

  test("이미 있는 상위 id면 변경 없음(dedup)", () => {
    const items = [node("a")];
    const r = applyCreated(items, 1, null, node("a"));
    expect(r.items).toBe(items); // 동일 참조
    expect(r.total).toBe(1);
  });

  test("이미 있는 대댓글 id면 변경 없음(dedup)", () => {
    const items = [node("a", [node("a1")])];
    const r = applyCreated(items, 1, "a", node("a1"));
    expect(r.items).toBe(items);
    expect(r.total).toBe(1);
  });

  test("부모가 현재 페이지에 없으면 대댓글은 무시", () => {
    const items = [node("a")];
    const r = applyCreated(items, 1, "ghost", node("x"));
    expect(r.items).toBe(items);
    expect(r.total).toBe(1);
  });
});

describe("applyDeleted", () => {
  test("상위+대댓글 있음 → 가림(내용 비움), total 불변", () => {
    const r = applyDeleted([node("a", [node("a1")])], 1, "a");
    expect(r.items[0].deleted).toBe(true);
    expect(r.items[0].content).toBe("");
    expect(r.items[0].replies).toHaveLength(1); // 답글 보존
    expect(r.total).toBe(1);
  });

  test("상위+대댓글 없음 → 제거, total-1", () => {
    const r = applyDeleted([node("a"), node("b")], 2, "a");
    expect(r.items.map((c) => c.id)).toEqual(["b"]);
    expect(r.total).toBe(1);
  });

  test("대댓글 → 부모에서 제거, total 불변", () => {
    const r = applyDeleted([node("a", [node("a1"), node("a2")])], 1, "a1");
    expect(r.items[0].replies.map((c) => c.id)).toEqual(["a2"]);
    expect(r.total).toBe(1);
  });

  test("없는 id → 변경 없음", () => {
    const items = [node("a")];
    const r = applyDeleted(items, 1, "ghost");
    expect(r.items).toBe(items);
    expect(r.total).toBe(1);
  });

  test("하드 삭제 두 번 적용해도 total은 한 번만 감소(idempotent)", () => {
    const r1 = applyDeleted([node("a"), node("b")], 2, "a");
    const r2 = applyDeleted(r1.items, r1.total, "a"); // SSE 에코 재적용
    expect(r2.items.map((c) => c.id)).toEqual(["b"]);
    expect(r2.total).toBe(1); // -1 한 번만
  });
});

describe("applyEdited", () => {
  test("상위 댓글 content 갱신 + edited", () => {
    const r = applyEdited([node("a"), node("b")], 2, "a", "수정됨");
    expect(r.items[0].content).toBe("수정됨");
    expect(r.items[0].edited).toBe(true);
    expect(r.items[1].content).toBe("c-b"); // 다른 댓글 불변
    expect(r.total).toBe(2);
  });

  test("대댓글 content 갱신 + edited, total 불변", () => {
    const r = applyEdited([node("a", [node("a1")])], 1, "a1", "답수정");
    expect(r.items[0].replies[0].content).toBe("답수정");
    expect(r.items[0].replies[0].edited).toBe(true);
    expect(r.total).toBe(1);
  });

  test("없는 id → 변경 없음", () => {
    const items = [node("a")];
    const r = applyEdited(items, 1, "ghost", "x");
    expect(r.items).toBe(items);
  });
});

describe("applyLikeCount", () => {
  test("상위/대댓글 likeCount 갱신(liked·content 불변), total 불변", () => {
    const items = [node("a", [node("a1")])];
    const r = applyLikeCount(items, 1, "a", 5);
    expect(r.items[0].likeCount).toBe(5);
    expect(r.items[0].content).toBe("c-a"); // 본문 불변
    const r2 = applyLikeCount(r.items, 1, "a1", 3);
    expect(r2.items[0].replies[0].likeCount).toBe(3);
    expect(r2.total).toBe(1);
  });
  test("없는 id → 변경 없음", () => {
    const items = [node("a")];
    expect(applyLikeCount(items, 1, "ghost", 9).items).toBe(items);
  });
});

describe("applyReaction", () => {
  test("신규 이모지 추가(reacted:false), 세트 순서 유지", () => {
    const items = [node("a")];
    const r = applyReaction(items, 1, "a", "😂", 2);
    expect(r.items[0].reactions).toEqual([
      { emoji: "😂", count: 2, reacted: false },
    ]);
    // 👍는 😂보다 세트에서 앞 → 추가 시 앞에 배치
    const r2 = applyReaction(r.items, 1, "a", "👍", 1);
    expect(r2.items[0].reactions.map((x) => x.emoji)).toEqual(["👍", "😂"]);
  });

  test("count 0이면 해당 이모지 제거, 내 reacted는 보존", () => {
    const items = [
      node("a"),
      // 대댓글에 내가 누른 👍
    ];
    items[0].reactions = [{ emoji: "👍", count: 3, reacted: true }];
    const r = applyReaction(items, 1, "a", "👍", 0);
    expect(r.items[0].reactions).toEqual([]);
    // 카운트만 바뀌면 reacted 보존
    items[0].reactions = [{ emoji: "👍", count: 3, reacted: true }];
    const r2 = applyReaction(items, 1, "a", "👍", 5);
    expect(r2.items[0].reactions).toEqual([
      { emoji: "👍", count: 5, reacted: true },
    ]);
  });

  test("대댓글 reactions 갱신, total 불변, 없는 id 무변경", () => {
    const items = [node("a", [node("a1")])];
    const r = applyReaction(items, 1, "a1", "🎉", 4);
    expect(r.items[0].replies[0].reactions).toEqual([
      { emoji: "🎉", count: 4, reacted: false },
    ]);
    expect(r.total).toBe(1);
    expect(applyReaction(items, 1, "ghost", "👍", 1).items).toBe(items);
  });
});

describe("appendLoaded", () => {
  test("기존에 없는 항목만 이어붙임(실시간 prepend된 댓글 중복 제거)", () => {
    const items = [node("live"), node("a")]; // live는 SSE로 먼저 들어옴
    const more = [node("a"), node("live"), node("c")]; // 다음 페이지에 a·live 재등장
    const merged = appendLoaded(items, more);
    expect(merged.map((c) => c.id)).toEqual(["live", "a", "c"]); // 중복 없음
  });
});

describe("큰 스레드 답글 — 전체 수·더 보기", () => {
  const at = (id: string, sec: number) => ({
    ...node(id),
    createdAt: new Date(Date.UTC(2030, 0, 1, 0, 0, sec)).toISOString(),
  });
  test("새 답글·지운 답글은 부모의 전체 답글 수도 맞춘다", () => {
    const top = { ...node("a", [at("r1", 1)]), replyCount: 60 };
    const created = applyCreated([top], 1, "a", at("r9", 9));
    expect(created.items[0].replyCount).toBe(61);
    const deleted = applyDeleted(created.items, 1, "r1");
    expect(deleted.items[0].replyCount).toBe(60);
  });

  test("더 받은 답글은 겹치지 않게 시간순으로 끼우고 커서를 바꾼다", () => {
    // 실시간으로 먼저 들어온 최신 답글(r9) 앞에, 숨어 있던 r2·r3이 들어가야 함
    const top = {
      ...node("a", [at("r1", 1), at("r9", 9)]),
      replyCount: 4,
      replyCursor: "c1",
    };
    const r = applyMoreReplies(
      [top],
      1,
      "a",
      [at("r2", 2), at("r3", 3), at("r9", 9)],
      null,
    );
    expect(r.items[0].replies.map((c) => c.id)).toEqual([
      "r1",
      "r2",
      "r3",
      "r9",
    ]);
    expect(r.items[0].replyCursor).toBeNull();
    expect(r.total).toBe(1);
  });

  test("상위 댓글 삭제: 화면에 안 받은 답글만 있어도(전체 수 > 0) 지우지 않고 '삭제된 댓글'로", () => {
    const top = { ...node("a"), replyCount: 3 };
    const r = applyDeleted([top], 1, "a");
    expect(r.items[0].deleted).toBe(true);
    expect(r.total).toBe(1);
  });
});

describe("답글 나눠 받기 보완", () => {
  const at = (id: string, sec: number) => ({
    ...node(id),
    createdAt: new Date(Date.UTC(2030, 0, 1, 0, 0, sec)).toISOString(),
  });

  test("고정 스레드가 목록에 이미 있으면 답글·커서를 목록 쪽에 합치고 고정을 푼다", () => {
    const listed = {
      ...node("a", [at("r1", 1)]),
      replyCount: 60,
      replyCursor: "c1",
    };
    const pinned = {
      ...node("a", [at("r1", 1), at("r55", 55)]),
      replyCount: 60,
      replyCursor: "c55",
    };
    const r = unpinIfLoaded({ items: [listed], total: 1, pinned: [pinned] });
    expect(r.pinned).toEqual([]);
    expect(r.items[0].replies.map((c) => c.id)).toEqual(["r1", "r55"]);
    expect(r.items[0].replyCursor).toBe("c55");
  });

  test("재동기화가 더 보기로 펼쳐 둔 뒤쪽 답글을 접지 않음(새 묶음 안에서 빠진 답글은 지워진 것)", () => {
    const prev = [
      {
        ...node("a", [at("r1", 1), at("r2", 2), at("r3", 3), at("r4", 4)]),
        replyCount: 5,
        replyCursor: "c4",
      },
    ];
    // 다시 받은 앞 묶음: r2가 그새 지워짐, 앞 묶음은 r3까지
    const next = [
      {
        ...node("a", [at("r1", 1), at("r3", 3)]),
        replyCount: 4,
        replyCursor: "c3",
      },
    ];
    const r = keepLoadedReplies(next, prev);
    expect(r[0].replies.map((c) => c.id)).toEqual(["r1", "r3", "r4"]);
    expect(r[0].replyCursor).toBe("c4"); // 더 뒤까지 받아 둔 쪽
    expect(r[0].replyCount).toBe(4); // 수는 서버 값
  });

  test("화면에 없는 답글이 지워져도(부모 id가 함께 오면) 전체 답글 수를 줄임", () => {
    const top = {
      ...node("a", [at("r1", 1)]),
      replyCount: 60,
      replyCursor: "c1",
    };
    const r = applyDeleted([top], 1, "r59", "a");
    expect(r.items[0].replyCount).toBe(59);
    expect(r.items[0].replies.map((c) => c.id)).toEqual(["r1"]);
  });

  test("더 받은 답글 정렬은 서버와 같이 (시각, id)", () => {
    const top = { ...node("a", [at("b", 1)]), replyCount: 2, replyCursor: "c" };
    const r = applyMoreReplies([top], 1, "a", [at("a2", 1)], null);
    expect(r.items[0].replies.map((c) => c.id)).toEqual(["a2", "b"]);
  });
});
