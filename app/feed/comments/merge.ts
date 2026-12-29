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
  return { items, total };
}

// ── 링크로 연 댓글(목록 밖 스레드) ──
// 목록(items/total)과 별도로 고정한 스레드 하나(pinned). 같은 병합을 양쪽에 적용하되, 새 상위 댓글은
// 목록에만(고정 영역엔 그 스레드만). 목록에 그 스레드가 들어오면(더보기·재동기화) 고정을 없앤다 — 중복 표시·
// 같은 요소 id 방지.
export type PinnedTree = Tree & { pinned: CommentNode[] };

export function unpinIfLoaded(t: PinnedTree): PinnedTree {
  const root = t.pinned[0];
  return root && exists(t.items, root.id) ? { ...t, pinned: [] } : t;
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
    ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return { ...t, replies, replyCursor: cursor };
  });
  return found ? { items: next, total } : { items, total };
}
