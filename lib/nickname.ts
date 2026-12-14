// 닉네임 정규화. 같은 글자로 보이는 다른 문자열로 남의 닉네임(관리자 포함)을 흉내 내지 못하게 한다.
// - normalizeNickname: 저장·표시용. 사용자가 쓴 모양(대소문자·전각·이모지)은 살리고, 보이지 않는 문자와
//   분해형 한글·여러 칸 공백처럼 "보기엔 같은데 문자열이 다른" 차이만 없앤다.
// - nicknameKey: 중복 비교용(DB 유일 인덱스 User.nicknameKey). 대소문자·전각/반각·공백·결합 문자까지 무시.
// 클라이언트에서도 쓸 수 있는 순수 함수(검증 스키마 공용).

// 폭이 없거나 화면에 안 보이는 문자: 제어 문자(Cc)·서식 문자(Cf — 폭 없는 공백, 방향 뒤집기, BOM, 소프트 하이픈 등),
// 한글 채움 문자(U+115F·U+1160·U+3164·U+FFA0), 결합 자소 조인(U+034F), 점자 빈칸(U+2800), 몽골어 모음 구분자 등.
// 단 이모지 결합(ZWJ U+200D)은 표시용에선 남긴다(👨‍👩‍👧가 세 개로 쪼개지지 않게) — 비교 키에선 지운다.
// (정규식 리터럴 대신 문자열 — 포매터가 \u 이스케이프를 실제 보이지 않는 문자로 바꿔 읽을 수 없게 되는 것 방지)
const INVISIBLE_DISPLAY = new RegExp(
  "(?:(?!\\u200d)[\\p{Cc}\\p{Cf}])|[\\u034f\\u115f\\u1160\\u17b4\\u17b5\\u180e\\u2800\\u3164\\uffa0]",
  "gu",
);
// 비교 키에서 추가로 지우는 것: ZWJ, 이체자 선택자(❤ vs ❤️ — 같은 하트)
const JOINERS = new RegExp(
  "[\\u200d\\ufe00-\\ufe0f\\u{e0100}-\\u{e01ef}]",
  "gu",
);

export const NICKNAME_MAX = 20; // 닉네임 최대 길이(가입·관리자 수정 검증, 멘션 후보)

export function normalizeNickname(input: string): string {
  return input
    .normalize("NFC")
    .replace(INVISIBLE_DISPLAY, "")
    .replace(/\s+/gu, " ")
    .trim();
}

export function nicknameKey(input: string): string {
  return normalizeNickname(input)
    .normalize("NFKC") // 전각·반각·호환 문자를 기본형으로(ＡＢＣ → ABC)
    .replace(INVISIBLE_DISPLAY, "") // NFKC가 만들어 낸 것까지 한 번 더
    .replace(JOINERS, "")
    .replace(/\s+/gu, "")
    .toLowerCase();
}

export const NICKNAME_TAKEN_MESSAGE = "이미 사용 중인 닉네임입니다.";

// 저장 단계에서 유일 제약에 걸림(검사와 저장 사이에 다른 회원이 먼저 가져감).
export class NicknameTakenError extends Error {
  constructor() {
    super(NICKNAME_TAKEN_MESSAGE);
    this.name = "NicknameTakenError";
  }
}
