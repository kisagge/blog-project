"use client";

// 목록 밖 폼(form 속성으로 묶인 선택 칸)을 한 번에 켜고 끈다 — 가입 신청 일괄 승인.
export default function SelectAll({
  formId,
  name,
}: {
  formId: string;
  name: string;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        onChange={(e) => {
          document
            .querySelectorAll<HTMLInputElement>(
              `input[type="checkbox"][form="${formId}"][name="${name}"]`,
            )
            .forEach((c) => (c.checked = e.currentTarget.checked));
        }}
      />
      모두 선택
    </label>
  );
}
