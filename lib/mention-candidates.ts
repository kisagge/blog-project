import { NICKNAME_MAX } from "@/lib/nickname";

// 멘션 후보 닉네임: 각 "@" 바로 뒤 글자로 시작하는 접두(1자~닉네임 최대 길이). 멘션된 닉네임은 반드시 이 중
// 하나와 정확히 같으므로(pickMentioned는 "@" 위치에서 startsWith), 회원 전체 대신 이 목록과 일치하는 회원만
// 읽으면 결과가 같다. 예전엔 "@"가 하나라도 있으면 승인 회원 전체를 읽었다.
const MAX_AT_SIGNS = 50; // 앞쪽 "@" 몇 개만 — 알릴 수 있는 인원(MAX_MENTIONS)도 정해져 있다

export function mentionCandidates(content: string): string[] {
  const out = new Set<string>();
  let seen = 0;
  for (
    let i = content.indexOf("@");
    i >= 0 && seen < MAX_AT_SIGNS;
    i = content.indexOf("@", i + 1)
  ) {
    seen++;
    const after = content.slice(i + 1, i + 1 + NICKNAME_MAX);
    for (let n = 1; n <= after.length; n++) out.add(after.slice(0, n));
  }
  return [...out];
}
