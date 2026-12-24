// 인증 코드 재전송 결과 안내(가입 인증·비밀번호 찾기 공용). 재전송 액션이 주소(?resent=)로 결과를 넘긴다.
const MESSAGES: Record<string, { text: string; error: boolean }> = {
  "1": {
    text: "새 코드를 보냈습니다. 메일함(스팸함 포함)을 확인해 주세요.",
    error: false,
  },
  limit: {
    text: "코드를 너무 자주 요청했습니다. 잠시 후 다시 시도해 주세요.",
    error: true,
  },
  error: {
    text: "코드를 보내지 못했습니다. 잠시 후 다시 시도해 주세요.",
    error: true,
  },
};

export default function ResendNotice({ resent }: { resent?: string }) {
  const m = resent ? MESSAGES[resent] : undefined;
  if (!m) return null;
  return (
    <p
      role={m.error ? "alert" : "status"}
      className={
        m.error
          ? "text-center text-sm text-red-600 dark:text-red-400"
          : "text-center text-sm text-green-700 dark:text-green-400"
      }
    >
      {m.text}
    </p>
  );
}
