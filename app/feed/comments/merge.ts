import type { CommentNode } from "@/lib/comments";
import { REACTION_EMOJIS, type ReactionSummary } from "@/lib/reactions";

type Tree = { items: CommentNode[]; total: number };

// 한 댓글의 reactions 배열에 (emoji, count) 적용. count===0이면 제거, 신규면 추가(reacted:false —
// SSE는 전역 카운트만 전달하므로 수신 뷰어의 reacted는 보존). 결과는 고정 세트 순서 유지.
function withReaction(
  reactions: ReactionSummary[],
  emoji: string,
  count: number,
): ReactionSummary[] {
  const byEmoji = new Map(reactions.map((r) => [r.emoji, r]));
  if (count <= 0) byEmoji.delete(emoji);
  else {
    const prev = byEmoji.get(emoji);
    byEmoji.set(emoji, { emoji, count, reacted: prev?.reacted ?? false });
  }
  return REACTION_EMOJIS.map((e) => byEmoji.get(e)).filter(
    (r): r is ReactionSummary => !!r,
  );
}

// 트리에 해당 id의 댓글(상위 또는 대댓글)이 이미 있는지.
function exists(items: CommentNode[], id: string): boolean {
  return items.some((t) => t.id === id || t.replies.some((r) => r.id === id));
}

// 새 댓글 병합. 이미 있으면 변경 없음(낙관적 삽입 + SSE 에코 중복 흡수).
// 상위면 맨 앞에 추가(+total), 대댓글이면 부모 아래에 추가(total 불변).
// 부모가 현재 페이지에 없으면 대댓글은 무시(no-op).
export function applyCreated(
  items: CommentNode[],
  total: number,
  parentId: string | null,
  node: CommentNode,
): Tree {
  if (exists(items, node.id)) return { items, total };
  if (parentId === null) {
    return { items: [node, ...items], total: total + 1 };
  }
  let inserted = false;
  const next = items.map((t) => {
    if (t.id !== parentId) return t;
    inserted = true;
    // 전체 답글 수도 함께(안 받은 답글이 있는 큰 스레드의 "답글 N개" 표시)
    return {
      ...t,
      replies: [...t.replies, node],
      replyCount: (t.replyCount ?? t.replies.length) + 1,
    };
  });
  return inserted ? { items: next, total } : { items, total };
}

// 좋아요 수 병합. 상위/대댓글의 likeCount를 서버 truth로 갱신(viewer의 liked는 불변).
export function applyLikeCount(
  items: CommentNode[],
  total: number,
  id: string,
  count: number,
): Tree {
  let changed = false;
  const next = items.map((t) => {
    if (t.id === id) {
      changed = true;
      return { ...t, likeCount: count };
    }
    if (t.replies.some((r) => r.id === id)) {
      changed = true;
      return {
        ...t,
        replies: t.replies.map((r) =>
          r.id === id ? { ...r, likeCount: count } : r,
        ),
      };
    }
    return t;
  });
  return changed ? { items: next, total } : { items, total };
}

// 리액션 병합. 상위/대댓글의 reactions 배열에서 해당 emoji 카운트를 서버 truth로 갱신
// (viewer의 reacted는 불변 — 본인 토글은 컴포넌트 낙관 상태가 소유). likeCount 병합과 동형.
export function applyReaction(
  items: CommentNode[],
  total: number,
  id: string,
  emoji: string,
  count: number,
): Tree {
  let changed = false;
  const next = items.map((t) => {
    if (t.id === id) {
      changed = true;
      return { ...t, reactions: withReaction(t.reactions, emoji, count) };
    }
    if (t.replies.some((r) => r.id === id)) {
      changed = true;
      return {
        ...t,
        replies: t.replies.map((r) =>
          r.id === id
            ? { ...r, reactions: withReaction(r.reactions, emoji, count) }
            : r,
        ),
      };
    }
    return t;
  });
  return changed ? { items: next, total } : { items, total };
}

// loadMore로 받은 다음 페이지를 이어붙이되, 실시간(SSE)으로 이미 들어온 상위 댓글과의
// 중복 제거. 정렬(인기순) 차이로 prepend된 신규 댓글이 다음 페이지에 다시 올 수 있어 필요.
export function appendLoaded(
  items: CommentNode[],
  more: CommentNode[],
): CommentNode[] {
  const seen = new Set(items.map((c) => c.id));
  return [...items, ...more.filter((c) => !seen.has(c.id))];
}

// 수정 병합. 상위/대댓글에서 해당 id의 content를 갱신 + edited 표시(total 불변).
// 같은 content 재적용은 idempotent(낙관적 + SSE 에코). 없으면 no-op.
export function applyEdited(
  items: CommentNode[],
  total: number,
  id: string,
  content: string,
): Tree {
  let changed = false;
  const next = items.map((t) => {
    if (t.id === id) {
      changed = true;
      return { ...t, content, edited: true };
    }
    if (t.replies.some((r) => r.id === id)) {
      changed = true;
      return {
        ...t,
        replies: t.replies.map((r) =>
          r.id === id ? { ...r, content, edited: true } : r,
        ),
      };
    }
    return t;
  });
  return changed ? { items: next, total } : { items, total };
}

// 삭제 병합. 상위+대댓글 있음 → 가림(내용 비움), 상위+대댓글 없음 → 제거(−total),
// 대댓글 → 부모에서 제거(total 불변). 없으면 변경 없음.
export function applyDeleted(
  items: CommentNode[],
  total: number,
  id: string,
  parentId?: string | null, // 삭제 이벤트가 함께 실어 옴 — 화면에 아직 안 받은 답글이 지워진 경우용
): Tree {
  const top = items.find((t) => t.id === id);
  if (top) {
    // 화면에 안 받은 답글만 있어도(큰 스레드) 답글이 있는 댓글 — 서버도 지우지 않고 "삭제된 댓글"로 둔다
    if (top.replies.length > 0 || (top.replyCount ?? 0) > 0) {
      const next = items.map((t) =>
        t.id === id ? { ...t, deleted: true, content: "" } : t,
      );
      return { items: next, total };
    }
    return { items: items.filter((t) => t.id !== id), total: total - 1 };
  }
  // 대댓글 삭제
  if (items.some((t) => t.replies.some((r) => r.id === id))) {
    const next = items.map((t) =>
      t.replies.some((r) => r.id === id)
        ? {
            ...t,
            replies: t.replies.filter((r) => r.id !== id),
            replyCount: Math.max((t.replyCount ?? t.replies.length) - 1, 0),
          }
        : t,
    );
    return { items: next, total };
  }
  // 화면에 안 받은 답글(큰 스레드의 뒤쪽)이 지워짐 → 그 부모의 전체 답글 수만 줄인다
  if (parentId && items.some((t) => t.id === parentId)) {
    const next = items.map((t) =>
      t.id === parentId && (t.replyCount ?? 0) > t.replies.length
        ? { ...t, replyCount: (t.replyCount ?? 0) - 1 }
        : t,
    );
    return { items: next, total };
  }
  return { items, total };
}

// 답글 순서는 서버와 같이 (시각, id) — id는 바이트 순(SQLite 문자열 비교)이라 localeCompare가 아닌 비교 연산.
const byTimeThenId = (a: CommentNode, b: CommentNode) =>
  a.createdAt < b.createdAt
    ? -1
    : a.createdAt > b.createdAt
      ? 1
      : a.id < b.id
        ? -1
        : a.id > b.id
          ? 1
          : 0;

// 같은 스레드의 두 사본(목록·고정, 또는 재동기화 전후)을 합친다: 답글은 겹침 없이 시간순, 커서는 더 뒤까지 받은 쪽.
// dropBefore: 이 시각까지의 답글은 base(새로 받은 쪽)를 그대로 믿는다 — 그 범위에서 base에 없는 답글은 지워진 것.
function mergeThread(
  base: CommentNode,
  extra: CommentNode,
  dropBefore?: string,
): CommentNode {
  const have = new Set(base.replies.map((r) => r.id));
  const added = extra.replies.filter(
    (r) => !have.has(r.id) && (!dropBefore || r.createdAt > dropBefore),
  );
  if (added.length === 0) return base;
  const replies = [...base.replies, ...added].sort(byTimeThenId);
  const extraFurther =
    extra.replies.length > 0 &&
    (base.replies.length === 0 ||
      byTimeThenId(
        extra.replies[extra.replies.length - 1],
        base.replies[base.replies.length - 1],
      ) > 0);
  return {
    ...base,
    replies,
    replyCursor: extraFurther ? (extra.replyCursor ?? null) : base.replyCursor,
  };
}

// 재동기화(다시 받은 앞 묶음)가 "답글 더 보기"로 펼쳐 둔 뒤쪽 답글을 접지 않게 이전 것을 이어 붙인다.
// 다시 받은 묶음 범위 안에서 빠진 답글은 그새 지워진 것이라 버린다. 답글 수는 서버 값.
export function keepLoadedReplies(
  next: CommentNode[],
  prev: CommentNode[],
): CommentNode[] {
  const before = new Map(prev.map((t) => [t.id, t]));
  return next.map((t) => {
    const old = before.get(t.id);
    if (!old || old.replies.length <= t.replies.length) return t;
    const lastNew = t.replies[t.replies.length - 1]?.createdAt;
    // 새 묶음이 전부(커서 없음)면 이전 답글을 붙일 이유가 없다 — 빠진 건 지워진 것
    if (!t.replyCursor) return t;
    return mergeThread(t, old, lastNew);
  });
}

// ── 링크로 연 댓글(목록 밖 스레드) ──
// 목록(items/total)과 별도로 고정한 스레드 하나(pinned). 같은 병합을 양쪽에 적용하되, 새 상위 댓글은
// 목록에만(고정 영역엔 그 스레드만). 목록에 그 스레드가 들어오면(더보기·재동기화) 고정을 없앤다 — 중복 표시·
// 같은 요소 id 방지.
export type PinnedTree = Tree & { pinned: CommentNode[] };

// 고정 스레드가 목록에 있으면(더보기·재동기화로 들어왔거나, 처음부터 목록에 있던 스레드의 뒤쪽 답글 링크)
// 고정 사본이 받아 둔 답글·커서를 목록 쪽에 합친 뒤 고정을 푼다 — 그냥 풀면 링크로 연 뒤쪽 답글이 사라졌다.
export function unpinIfLoaded(t: PinnedTree): PinnedTree {
  const root = t.pinned[0];
  if (!root || !exists(t.items, root.id)) return t;
  return {
    ...t,
    items: t.items.map((i) => (i.id === root.id ? mergeThread(i, root) : i)),
    pinned: [],
  };
}

export function applyBoth(
  t: PinnedTree,
  fn: (items: CommentNode[], total: number) => Tree,
  { pinned = true } = {},
): PinnedTree {
  const main = fn(t.items, t.total);
  const nextPinned =
    pinned && t.pinned.length ? fn(t.pinned, 0).items : t.pinned;
  return unpinIfLoaded({ ...main, pinned: nextPinned });
}

// 답글 더 보기 결과를 그 스레드에 끼운다: 이미 있는 답글(실시간으로 먼저 들어온 것)은 건너뛰고 시간순으로,
// 다음 커서로 교체. 부모가 없으면 그대로.
export function applyMoreReplies(
  items: CommentNode[],
  total: number,
  parentId: string,
  nodes: CommentNode[],
  cursor: string | null,
): Tree {
  let found = false;
  const next = items.map((t) => {
    if (t.id !== parentId) return t;
    found = true;
    const have = new Set(t.replies.map((r) => r.id));
    const replies = [
      ...t.replies,
      ...nodes.filter((n) => !have.has(n.id)),
    ].sort(byTimeThenId);
    return { ...t, replies, replyCursor: cursor };
  });
  return found ? { items: next, total } : { items, total };
}
