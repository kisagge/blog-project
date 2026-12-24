"use client";
import { createContext, useContext, useMemo } from "react";

// 뷰어가 숨긴 회원 id — 댓글 트리 어디서든(실시간 추가 댓글 포함) 렌더 단계에서 접는다.
const MutedUsersContext = createContext<ReadonlySet<string>>(new Set());

export function MutedUsersProvider({
  ids,
  children,
}: {
  ids: string[];
  children: React.ReactNode;
}) {
  const set = useMemo(() => new Set(ids), [ids]);
  return (
    <MutedUsersContext.Provider value={set}>
      {children}
    </MutedUsersContext.Provider>
  );
}

export function useIsMuted(userId: string): boolean {
  return useContext(MutedUsersContext).has(userId);
}

// 답글을 달 수 없는 상대(뷰어와 차단 관계인 회원, lib/blocks) — 그 회원의 댓글엔 답글 버튼을 숨긴다.
// all: 글 작성자와 차단 관계라 이 글에선 어떤 댓글에도 답글을 달 수 없음. 서버가 막는 것을 화면에서 미리(다 쓰고 나서야
// 오류를 보지 않게).
type ReplyBlock = { all: boolean; ids: ReadonlySet<string> };
const ReplyBlockContext = createContext<ReplyBlock>({
  all: false,
  ids: new Set(),
});

export function ReplyBlockProvider({
  all,
  ids,
  children,
}: {
  all: boolean;
  ids: string[];
  children: React.ReactNode;
}) {
  const value = useMemo(() => ({ all, ids: new Set(ids) }), [all, ids]);
  return (
    <ReplyBlockContext.Provider value={value}>
      {children}
    </ReplyBlockContext.Provider>
  );
}

export function useCanReplyTo(userId: string): boolean {
  const b = useContext(ReplyBlockContext);
  return !b.all && !b.ids.has(userId);
}
