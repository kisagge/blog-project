import { describe, expect, test } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import WeightChart from "./weight-chart";

const points = [
  { date: "2026-12-01", kg: 73.5 },
  { date: "2026-12-10", kg: 72.9 },
  { date: "2026-12-27", kg: 72.3 },
];

describe("체중 추이 그래프", () => {
  test("그래프 이름에 기간·요약, 점마다 표시, 표로도 볼 수 있음", () => {
    render(<WeightChart points={points} from="2026-11-29" to="2026-12-28" />);
    const chart = screen.getByRole("group", {
      name: "최근 30일 체중: 73.5kg에서 72.3kg, 최저 72.3kg · 최고 73.5kg",
    });
    expect(chart.querySelectorAll("circle[data-point]")).toHaveLength(3);
    // 키 안내는 화면에도 보이게(시각 키보드 사용자)
    expect(screen.getByText(/←\/→/)).not.toHaveClass("sr-only");
    const table = screen.getByRole("table", { name: "날짜별 체중" });
    expect(within(table).getAllByRole("row")).toHaveLength(4); // 머리 + 3
    expect(within(table).getByText("12월 27일")).toBeInTheDocument();
  });

  test("키보드 ←/→로 날짜를 옮기며 값이 나오고, 벗어나면 숨김", () => {
    render(<WeightChart points={points} from="2026-11-29" to="2026-12-28" />);
    const plot = screen.getByRole("group", { name: /체중/ });
    fireEvent.focus(plot);
    expect(screen.getByRole("status")).toHaveTextContent("12월 27일 72.3kg");
    fireEvent.keyDown(plot, { key: "ArrowLeft" });
    expect(screen.getByRole("status")).toHaveTextContent("12월 10일 72.9kg");
    fireEvent.keyDown(plot, { key: "Home" });
    expect(screen.getByRole("status")).toHaveTextContent("12월 1일 73.5kg");
    fireEvent.blur(plot);
    expect(screen.getByRole("status")).toHaveTextContent("");
  });
});

describe("마우스 움직임은 안내하지 않음", () => {
  test("포인터로 옮기면 그림 위 값만 바뀌고, 화면 읽기 안내(status)는 그대로", () => {
    render(<WeightChart points={points} from="2026-11-29" to="2026-12-28" />);
    const svg = document.querySelector("svg")!;
    fireEvent.pointerMove(svg, { clientX: 10 });
    expect(screen.getByRole("status")).toHaveTextContent("");
  });
});

describe("이동평균선", () => {
  test("평균선이 있으면 범례·표에 함께, 키보드 안내에도 평균", () => {
    render(
      <WeightChart
        points={points}
        average={[
          { date: "2026-12-01", kg: 73.5 },
          { date: "2026-12-10", kg: 73.2 },
          { date: "2026-12-27", kg: 72.6 },
        ]}
        from="2026-11-29"
        to="2026-12-28"
      />,
    );
    expect(screen.getAllByText("7일 평균")).toHaveLength(2); // 범례 + 표 머리말
    expect(document.querySelector("polyline[data-average]")).not.toBeNull();
    expect(
      screen.getByRole("columnheader", { name: "7일 평균" }),
    ).toBeInTheDocument();
    const plot = screen.getByRole("group", { name: /체중/ });
    fireEvent.focus(plot);
    expect(screen.getByRole("status")).toHaveTextContent(
      "12월 27일 72.3kg, 7일 평균 72.6kg",
    );
  });
});
