"use client";
import { useEffect } from "react";

// 인쇄(·PDF 저장) 직전 라이트 테마로 바꿨다가 인쇄 후 되돌린다. 어두운 테마(dark·brand) 그대로 인쇄하면
// 브라우저가 배경색을 빼서 밝은 글자가 흰 종이에 찍힌다 — 테마별 규칙이 여러 곳에 흩어져 있어 CSS로 하나하나
// 덮는 대신 테마 자체를 잠깐 바꾼다. 저장된 테마 선택(localStorage)은 건드리지 않는다.
export default function PrintTheme() {
  useEffect(() => {
    const root = document.documentElement;
    let saved: string | null | undefined; // undefined = 인쇄 전환 없음
    const before = () => {
      if (saved !== undefined) return; // 인쇄 중 다시 와도(PDF 저장 등) 원래 테마를 덮어쓰지 않게
      saved = root.getAttribute("data-theme");
      root.setAttribute("data-theme", "light");
    };
    const after = () => {
      if (saved === undefined) return;
      if (saved === null) root.removeAttribute("data-theme");
      else root.setAttribute("data-theme", saved);
      saved = undefined;
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  return null;
}
