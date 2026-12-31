import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("./actions", () => ({
  saveRemindersAction: vi.fn(async () => ({
    done: true,
    message: "알림 설정을 저장했습니다.",
  })),
}));
vi.mock("@/app/push-toggle", () => ({ default: () => null }));

import ReminderForm from "./reminder-form";
import { saveRemindersAction } from "./actions";

describe("기록 알림 설정", () => {
  test("저장값으로 시작, 켜고 시각을 바꿔 저장하면 보낸 값·안내, 고른 값 유지", async () => {
    render(
      <ReminderForm
        reminders={{
          weight: { enabled: false, hour: 9 },
          meals: { enabled: true, hour: 21 },
        }}
      />,
    );
    expect(
      screen.getByRole("checkbox", { name: "체중 알림" }),
    ).not.toBeChecked();
    expect(screen.getByLabelText("식단 알림 시각")).toHaveValue("21");
    fireEvent.click(screen.getByRole("checkbox", { name: "체중 알림" }));
    fireEvent.change(screen.getByLabelText("체중 알림 시각"), {
      target: { value: "8" },
    });
    fireEvent.click(screen.getByRole("button", { name: "알림 설정 저장" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "알림 설정을 저장했습니다.",
      ),
    );
    const sent = vi.mocked(saveRemindersAction).mock.calls[0][1] as FormData;
    expect([
      sent.get("weightOn"),
      sent.get("weightHour"),
      sent.get("mealsOn"),
    ]).toEqual(["on", "8", "on"]);
    expect(screen.getByLabelText("체중 알림 시각")).toHaveValue("8");
    expect(screen.getAllByRole("option", { name: "오전 8시" })).toHaveLength(2); // 두 시각 칸 모두
  });
});
