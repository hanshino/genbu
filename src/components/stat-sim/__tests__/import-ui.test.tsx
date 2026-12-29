import { expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { ImportDialog } from "../import-dialog";
import { ImportCompareCard } from "../import-compare-card";
import { ImportResultCard } from "../import-result-card";

it("ImportDialog：空白不能送出，送出時去頭尾空白，匯入中停用，錯誤時保留輸入內容", async () => {
  const user = userEvent.setup();
  const onSubmit = vi.fn();
  const props = { open: true, onOpenChange: () => {}, onSubmit };
  const { rerender } = render(<ImportDialog {...props} status="idle" />);
  const area = screen.getByLabelText("貼上匯入字串");
  const submit = screen.getByRole("button", { name: "匯入" });
  await user.type(area, "   ");
  expect(submit).toBeDisabled();
  await user.type(area, "TTHOL1.abc");
  await user.click(submit);
  expect(onSubmit).toHaveBeenCalledWith("TTHOL1.abc");

  rerender(<ImportDialog {...props} status="pending" />);
  expect(screen.getByRole("button", { name: "匯入中" })).toBeDisabled();
  rerender(<ImportDialog {...props} status="error" error="字串不完整" />);
  expect(area).toHaveValue("   TTHOL1.abc");
  expect(area).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("alert")).toHaveTextContent("字串不完整");
  expect(screen.getByRole("button", { name: "重新匯入" })).toBeEnabled();
});

it("ImportCompareCard：模擬值為 null 顯示無法計算，差值為 0 的列淡化", () => {
  const reason = "遠程物攻公式未定";
  render(
    <ImportCompareCard
      onClose={() => {}}
      rows={[
        { key: "str", label: "力", group: "六圍", game: 69, sim: 59 },
        { key: "pow", label: "內", group: "六圍", game: 1, sim: 1 },
        { key: "atk", label: "物攻", group: "攻防", game: 753, sim: null, reason },
      ]}
    />,
  );
  const row = (key: string) => screen.getByTestId(`compare-row-${key}`);
  expect(row("atk")).toHaveTextContent("無法計算");
  expect(row("atk")).toHaveTextContent(reason);
  expect(row("pow")).toHaveAttribute("data-same", "true");
  expect(row("str")).not.toHaveAttribute("data-same");
  expect(within(row("str")).getByText("+10")).toBeInTheDocument();
});

it("ImportResultCard：提示依 severity 分兩區；沒有提示時顯示乾淨成功狀態", () => {
  const props: ComponentProps<typeof ImportResultCard> = {
    characterName: "測試（匯入）",
    renamed: true,
    app: "tthol-reader v1.8.2",
    at: "2026-10-02T06:31:00Z",
    summary: {
      sectName: "天師",
      level: 112,
      rebirthPoints: 0,
      equipCount: 8,
      passiveCount: 11,
      meridianHref: "/tools/meridian#x",
    },
    diagnostics: [
      { code: "a", severity: "warning", message: "轉生點數無法推算，已填 0" },
      { code: "b", severity: "info", message: "嫁衣神功已改為 Lv4" },
      { code: "c", severity: "warning", message: "副門派技能超過兩個" },
    ],
    onClose: () => {},
  };
  const { rerender } = render(<ImportResultCard {...props} />);
  const region = (name: string) => within(screen.getByRole("region", { name }));
  expect(region("需要注意").getAllByRole("listitem")).toHaveLength(2);
  expect(region("已自動調整").getByText("嫁衣神功已改為 Lv4")).toBeInTheDocument();
  expect(screen.getByText("原名撞名，已自動改名")).toBeInTheDocument();
  const link = screen.getByRole("link", { name: "在經脈模擬器開啟" });
  expect(link).toHaveAttribute("href", "/tools/meridian#x");

  const summary = { ...props.summary, meridianHref: null };
  rerender(<ImportResultCard {...props} renamed={false} summary={summary} diagnostics={[]} />);
  expect(screen.getByText(/全部都對得上/)).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "需要注意" })).toBeNull();
  expect(screen.queryByText("原名撞名，已自動改名")).toBeNull();
  expect(screen.queryByRole("link", { name: "在經脈模擬器開啟" })).toBeNull();
});
