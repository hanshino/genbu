import { describe, it, expect, beforeAll, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { CombatTable } from "../combat/combat-table";
import type { ObtainMap } from "../obtain";
import { BUILDS } from "@/lib/combat-score/builds";
import type { CombatEntry, CombatRanking, PanelSummary } from "@/lib/combat-score/ranking-shared";

beforeAll(() => {
  Element.prototype.scrollIntoView ??= function () {};
  Element.prototype.animate ??= function () {
    return {} as Animation;
  };
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

const panel = (atk: number): PanelSummary => ({ atk, matk: 0, hit: 500, crit: 0, hpMax: 1000, attrs: {} as PanelSummary["attrs"] });
const entry = (id: number, name: string, gain: number, damage: number): CombatEntry => ({
  id,
  name,
  level: 100,
  gain,
  damage,
  skill: "霸修羅刀",
  panel: panel(1000 + id),
  stats: { atk: id },
});

const ranking: CombatRanking = {
  buildId: "bad-blade",
  level: 200,
  slotKey: "horse",
  target: { minLevel: 191, maxLevel: 200, extraDef: 0, magicDef: 0, baseDodge: 0 },
  reference: {
    skill: "霸修羅刀",
    damage: 10000,
    panel: panel(1002),
    hitNeed: 400,
    gear: [{ slot: "horse", label: "座騎", id: 2, name: "參考馬", level: 100, lowImpact: false }],
  },
  referenceItemId: 2,
  empty: { damage: 9000, panel: panel(900) },
  entries: [entry(1, "好馬", 0.12, 10200), entry(2, "參考馬", 0.1, 10000), entry(3, "差馬", 0.05, 9500)],
};
const build = BUILDS.find((b) => b.id === "bad-blade")!;

describe("CombatTable", () => {
  it("取得標籤在名稱旁、不多一欄；展開列有「哪裡拿」；篩選時名次照全部裝備排", () => {
    const obtainMap: ObtainMap = new Map([[3, [{ kind: "sale", label: "測試禮盒", href: "/items/34401", prob: 0.005 }]]]);
    const props = { ranking, rows: ranking.entries, build, highlightId: null, iconMap: new Map(), obtainMap };
    const { rerender } = render(<CombatTable {...props} topUpIds={new Set([1])} />);
    expect(document.querySelectorAll("thead th")).toHaveLength(6);
    const rowText = (id: number) => document.querySelector(`tr[data-flip-id="${id}"]`)!.textContent;
    expect(rowText(3)).toContain("商城0.5%");
    expect(rowText(2)).not.toContain("商城");
    expect(rowText(1)).toContain("儲值活動");
    fireEvent.click(screen.getByRole("button", { name: "差馬：為什麼是這個分數" }));
    const panelRow = document.getElementById("why-3")!;
    expect(within(panelRow).getByRole("link", { name: "測試禮盒" }).getAttribute("href")).toBe("/items/34401");
    rerender(<CombatTable {...props} obtainFilter="sale" />);
    const rows = [...document.querySelectorAll("tbody tr[data-flip-id]")];
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toMatch(/^3差馬/);
  });

  it("只有「比建議配置」一欄分數，建議配置那件標基準", () => {
    render(<CombatTable ranking={ranking} rows={ranking.entries} build={build} highlightId={null} iconMap={new Map()} />);
    const heads = [...document.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads).toContain("比建議配置");
    expect(heads).not.toContain("比空著");
    const refRow = screen.getAllByRole("row").find((r) => r.textContent?.includes("參考馬"))!;
    expect(within(refRow).getByText("基準")).toBeTruthy();
    expect(screen.getByText("+2.0%")).toBeTruthy(); // 好馬 0.12 − 0.10
  });

  it("展開說明跟建議配置那件比，colSpan 等於欄數、窄螢幕藏的欄不用 display:none（手機展開時名稱欄被擠掉的回歸）", () => {
    render(<CombatTable ranking={ranking} rows={ranking.entries} build={build} highlightId={null} iconMap={new Map()} />);
    fireEvent.click(screen.getByRole("button", { name: "好馬：為什麼是這個分數" }));
    const panelRow = document.getElementById("why-1")!;
    expect(within(panelRow).getByText("參考馬 → 好馬")).toBeTruthy();
    expect(panelRow.textContent).toContain("10,000 → 10,200");
    const heads = document.querySelectorAll("thead th");
    for (const th of heads) expect(th.className.split(/\s+/)).not.toContain("hidden");
    expect(panelRow.querySelector("td")!.colSpan).toBe(heads.length);
  });

  it("建議配置那件自己展開時，改成跟空著比", () => {
    render(<CombatTable ranking={ranking} rows={ranking.entries} build={build} highlightId={null} iconMap={new Map()} />);
    fireEvent.click(screen.getByRole("button", { name: "參考馬：為什麼是這個分數" }));
    const panelRow = document.getElementById("why-2")!;
    expect(within(panelRow).getByText("座騎空著 → 參考馬")).toBeTruthy();
    expect(panelRow.textContent).toContain("9,000 → 10,000");
  });
});

describe("CombatTable 以這件為基準", () => {
  // 命中各不同：命中提示要講基準配置的命中。
  const withHit = (e: CombatEntry, hit: number): CombatEntry => ({ ...e, panel: { ...e.panel, hit } });
  const r: CombatRanking = {
    ...ranking,
    entries: [
      withHit(entry(1, "好馬", 0.12, 10200), 610),
      withHit(entry(2, "參考馬", 0.1, 10000), 500),
      { ...withHit(entry(3, "差馬", 0.05, 9500), 450), stats: { atk: 3, hit: 20 } },
    ],
  };
  const renderWith = (baseId: number | null, onBaseChange = vi.fn()) => {
    render(
      <CombatTable
        ranking={r}
        rows={r.entries}
        build={build}
        highlightId={null}
        baseId={baseId}
        onBaseChange={onBaseChange}
        iconMap={new Map()}
      />,
    );
    return onBaseChange;
  };
  const rowOf = (name: string) => screen.getAllByRole("row").find((x) => x.textContent?.includes(name))!;

  it("換基準後欄名、基準列、% 都跟那件比（佔基準那件的每下傷害）", () => {
    renderWith(1);
    const heads = [...document.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads).toContain("比 好馬");
    expect(within(rowOf("好馬")).getByText("基準")).toBeTruthy();
    expect(within(rowOf("參考馬")).getByText("-2.0%")).toBeTruthy(); // (10000 − 10200) / 10200
    expect(within(rowOf("差馬")).getByText("-6.9%")).toBeTruthy(); // (9500 − 10200) / 10200
    // 建議配置那件還留著標籤
    expect(within(rowOf("參考馬")).getAllByText("建議配置").length).toBeGreaterThan(0);
  });

  it("圖釘：按別件換基準、按建議配置那件等於還原、按基準那件還原", () => {
    const on = renderWith(1);
    fireEvent.click(screen.getByRole("button", { name: "以差馬為基準" }));
    expect(on).toHaveBeenLastCalledWith(3);
    fireEvent.click(screen.getByRole("button", { name: "以參考馬為基準" }));
    expect(on).toHaveBeenLastCalledWith(null);
    fireEvent.click(screen.getByRole("button", { name: "好馬是目前的基準，按一下回到預設" }));
    expect(on).toHaveBeenLastCalledWith(null);
  });

  it("預設基準（建議配置那件）的圖釘不能按", () => {
    const on = renderWith(null);
    const pin = screen.getByRole("button", { name: "參考馬是目前的基準" });
    expect(pin.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(pin);
    expect(on).not.toHaveBeenCalled();
  });

  it("展開說明跟基準比，命中提示用基準配置的命中；面板最上面有「以這件為基準」（手機用）", () => {
    const on = renderWith(1);
    fireEvent.click(screen.getByRole("button", { name: "差馬：為什麼是這個分數" }));
    const panelRow = document.getElementById("why-3")!;
    expect(within(panelRow).getByText("換掉基準的")).toBeTruthy();
    expect(within(panelRow).getByText("好馬 → 差馬")).toBeTruthy();
    expect(panelRow.textContent).toContain("10,200 → 9,500");
    expect(panelRow.textContent).toContain("用好馬時命中 610");
    const first = panelRow.querySelector("td")!.firstElementChild!;
    expect(first.textContent).toBe("以這件為基準");
    fireEvent.click(first);
    expect(on).toHaveBeenLastCalledWith(3);
  });

  it("基準那件不在前 limit 名也列出來", () => {
    render(
      <CombatTable ranking={r} rows={r.entries} build={build} highlightId={null} baseId={3} iconMap={new Map()} limit={1} />,
    );
    expect(rowOf("差馬")).toBeTruthy();
    expect(within(rowOf("差馬")).getByText("基準")).toBeTruthy();
  });
});
