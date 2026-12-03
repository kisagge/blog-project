import { describe, expect, test } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import ReleaseField from "./release-field";

const hidden = (c: HTMLElement, name: string) =>
  (c.querySelector(`input[type="hidden"][name="${name}"]`) as HTMLInputElement)
    .value;

describe("ReleaseField(발행 전 관리자 글 편집)", () => {
  test("예약된 글: '예약 발행'이 선택되고 기존 시각이 채워짐", () => {
    const { container } = render(
      <ReleaseField scheduledAt="2099-01-02T09:30" />,
    );
    expect(screen.getByRole("group", { name: "발행" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "예약 발행" })).toBeChecked();
    // 선택지 설명은 이름이 아니라 설명으로 연결
    expect(
      screen.getByRole("radio", { name: "예약 발행" }),
    ).toHaveAccessibleDescription(/정한 시각에 자동으로 게시/);
    expect(hidden(container, "release")).toBe("schedule");
    expect(hidden(container, "scheduledAt")).toBe("2099-01-02T09:30");
    expect(screen.getByLabelText(/시간/)).toHaveValue("09:30");
    expect(screen.getByText(/발행 예정/)).toBeInTheDocument();
  });

  test("예약 없는 초안: '초안으로 보관'이 기본, 시각 선택 숨김", () => {
    const { container } = render(<ReleaseField scheduledAt={null} />);
    expect(screen.getByRole("radio", { name: /초안으로 보관/ })).toBeChecked();
    expect(hidden(container, "release")).toBe("draft");
    expect(screen.queryByLabelText("예약 발행 날짜")).toBeNull();
  });

  test("선택을 바꾸면 전송값이 바뀜(취소·바로 게시)", () => {
    const { container } = render(
      <ReleaseField scheduledAt="2099-01-02T09:30" />,
    );
    fireEvent.click(screen.getByRole("radio", { name: /초안으로 보관/ }));
    expect(hidden(container, "release")).toBe("draft");
    expect(screen.queryByLabelText(/시간/)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /바로 게시/ }));
    expect(hidden(container, "release")).toBe("now");
  });
});
