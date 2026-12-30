// 식단 내보내기(CSV)·주별 요약 — 순수 함수.
import { describe, expect, test } from "vitest";
import { summarizeWeeks, toCsv } from "@/lib/diet-report";

describe("CSV", () => {
  test("엑셀 한글용 BOM, 쉼표·따옴표·줄바꿈은 따옴표로, 수식처럼 시작하는 칸은 막음, 줄 끝 CRLF", () => {
    const csv = toCsv(
      ["날짜", "음식"],
      [
        ["2026-12-28", "김밥, 라면"],
        ["2026-12-28", '"특제" 소스'],
        ["2026-12-28", "=HYPERLINK(1)"],
        ["2026-12-28", "+82"],
        ["2026-12-28", 420],
      ],
    );
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.slice(1).split("\r\n")).toEqual([
      "날짜,음식",
      '2026-12-28,"김밥, 라면"',
      '2026-12-28,"""특제"" 소스"',
      "2026-12-28,'=HYPERLINK(1)",
      "2026-12-28,'+82",
      "2026-12-28,420",
      "",
    ]);
  });
});

describe("주별 요약", () => {
  test("월요일 시작 주마다 하루 평균(기록한 날만, 오늘 제외)·평균 체중·지난주 대비 변화, 최근 주가 위", () => {
    // 오늘 2026-12-30(수). 이번 주 = 12/28(월)~, 지난주 = 12/21~12/27
    const totals = new Map([
      ["2026-12-21", { kcal: 2000, proteinG: 150 }],
      ["2026-12-23", { kcal: 1800, proteinG: 130 }],
      ["2026-12-28", { kcal: 2200, proteinG: 160 }],
      ["2026-12-30", { kcal: 500, proteinG: 30 }], // 오늘 — 빠짐
    ]);
    const weights = [
      { date: "2026-12-14", kg: 74 },
      { date: "2026-12-22", kg: 73.4 },
      { date: "2026-12-26", kg: 73 },
      { date: "2026-12-29", kg: 72.6 },
      { date: "2026-12-30", kg: 72.4 }, // 체중은 오늘도 넣음(그날 재면 끝)
    ];
    const weeks = summarizeWeeks({
      today: "2026-12-30",
      totals,
      weights,
      weeks: 3,
    });
    expect(weeks).toEqual([
      {
        start: "2026-12-28",
        end: "2027-01-03",
        days: 1,
        kcal: 2200,
        proteinG: 160,
        kg: 72.5,
        kgChange: -0.7,
      },
      {
        start: "2026-12-21",
        end: "2026-12-27",
        days: 2,
        kcal: 1900,
        proteinG: 140,
        kg: 73.2,
        kgChange: -0.8,
      },
      {
        start: "2026-12-14",
        end: "2026-12-20",
        days: 0,
        kcal: null,
        proteinG: null,
        kg: 74,
        kgChange: null, // 그 전 주 기록 없음
      },
    ]);
  });
});
