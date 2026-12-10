import { useEffect, useRef } from "react";
import {
  resilientEventSource,
  type ResilientStream,
} from "@/app/ui/resilient-event-source";

// 사이트 공통 SSE(/api/events: 알림 미읽음·관리자 신고 수)를 탭당 연결 1개로 공유.
// 헤더 벨과 관리자 내비가 각자 연결을 열면 HTTP/1.1 동시 연결 한도(출처당 6)를 빨리 소모하므로,
// 첫 구독 때 열고 마지막 구독 해제 때 닫는다. 끊기면 다시 연결(배포 중 502 포함 — resilient-event-source),
// 다시 연결되면 서버가 현재 값을 처음부터 보내 준다.
const URL = "/api/events";
let shared: { stream: ResilientStream; refs: number } | null = null;

function acquire(): ResilientStream {
  if (!shared) shared = { stream: resilientEventSource(URL), refs: 0 };
  shared.refs++;
  return shared.stream;
}

function release() {
  if (!shared) return;
  shared.refs--;
  if (shared.refs === 0) {
    shared.stream.close();
    shared = null;
  }
}

// 이름 있는 이벤트(event: name)의 data를 받음. 최신 cb는 ref로 들고 있어 재구독하지 않는다.
export function useServerEvent(name: string, cb: (data: string) => void) {
  const cbRef = useRef(cb);
  useEffect(() => {
    cbRef.current = cb;
  });
  useEffect(() => {
    const off = acquire().on(name, (e) => cbRef.current(e.data));
    return () => {
      off();
      release();
    };
  }, [name]);
}
