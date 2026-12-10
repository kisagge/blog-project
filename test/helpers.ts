// 여러 테스트가 같은 모양으로 쓰던 픽스처·헬퍼. (테스트 전용 — 앱 코드에서 import하지 않는다)

// 서버 액션 폼 입력: { name: value } → FormData.
export function formData(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

// 1×1 PNG(매직바이트·치수 검증을 통과하는 최소 이미지). 청크 길이·CRC가 맞아야 함 — 업로드가 메타데이터 제거를 위해 구조를 끝까지 검사한다.
export const PNG_1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

// 업로드 입력용 PNG 파일.
export function pngFile(name = "a.png"): File {
  return new File([PNG_1x1], name, { type: "image/png" });
}

// 브라우저 EventSource 대역(SSE 소비 컴포넌트 테스트). 생성된 인스턴스를 모아 두어 테스트가
// onopen/onmessage를 직접 호출해 이벤트를 흉내 낸다. vi.stubGlobal("EventSource", FakeEventSource)로 사용.
export class FakeEventSource {
  static instances: FakeEventSource[] = [];
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  url: string;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 0;
  closed = false;
  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }
  listeners = new Map<string, Set<(e: { data: string }) => void>>();
  addEventListener(name: string, cb: (e: { data: string }) => void) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name)!.add(cb);
  }
  removeEventListener(name: string, cb: (e: { data: string }) => void) {
    this.listeners.get(name)?.delete(cb);
  }
  // 이름 있는 SSE 이벤트(event: name) 흉내.
  emit(name: string, data: string) {
    this.listeners.get(name)?.forEach((cb) => cb({ data }));
  }
  // 이름 없는 메시지 — 브라우저처럼 onmessage와 "message" 리스너 모두에 전달.
  message(data: string) {
    this.onmessage?.({ data });
    this.emit("message", data);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  // 연결 성공 흉내.
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  // 오류 흉내. fatal이면 브라우저가 재연결을 포기한 상태(배포 중 502·연결 상한 429 등 HTTP 오류),
  // 아니면 네트워크 끊김이라 브라우저가 스스로 다시 연결하는 중(CONNECTING).
  fail(fatal = true) {
    this.readyState = fatal ? 2 : 0;
    this.onerror?.();
  }
}
