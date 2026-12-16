// 프로세스 메모리 캐시(단일 컨테이너 전제 — rate-limit·이벤트 버스와 같은 가정).
// 만료(ttlMs) + 개수 상한(max, 가장 오래 안 쓴 것부터 버림). 진행 중인 계산은 Promise를 공유해
// 동시에 몰린 같은 요청이 한 번만 계산하고, 실패한 계산은 저장하지 않는다(다음 요청이 재시도).
// name을 주면 프로세스 전역(globalThis)에 둔다 — 운영 빌드는 이 모듈을 계층(라우트 핸들러·서버 액션·
// instrumentation)마다 따로 평가해, 모듈 변수면 관리자 액션이 비운 캐시와 RSS 라우트가 읽는 캐시가 달랐다
// (비공개로 돌린 글이 RSS에 TTL 동안 남음 — 실서버에서 재현). lib/prisma·lib/events와 같은 이유.
type Entries = Map<string, { at: number; value: Promise<unknown> }>;
const shared = ((
  globalThis as unknown as { __ttlCaches?: Map<string, Entries> }
).__ttlCaches ??= new Map());

export function createTtlCache<V>({
  ttlMs,
  max,
  name,
}: {
  ttlMs: number;
  max: number;
  name?: string;
}) {
  let entries = new Map<string, { at: number; value: Promise<V> }>();
  if (name) {
    if (!shared.has(name)) shared.set(name, entries as Entries);
    entries = shared.get(name) as typeof entries;
  }

  function getOrSet(key: string, compute: () => Promise<V>): Promise<V> {
    const hit = entries.get(key);
    if (hit && Date.now() - hit.at < ttlMs) {
      entries.delete(key); // 최근 사용으로 갱신(Map은 삽입 순서 유지)
      entries.set(key, hit);
      return hit.value;
    }
    const value = compute();
    entries.delete(key);
    entries.set(key, { at: Date.now(), value });
    value.catch(() => {
      if (entries.get(key)?.value === value) entries.delete(key);
    });
    while (entries.size > max) entries.delete(entries.keys().next().value!);
    return value;
  }

  return { getOrSet, clear: () => entries.clear() };
}
