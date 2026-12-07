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
