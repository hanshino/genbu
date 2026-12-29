import { describe, expect, it } from "vitest";
import {
  EVENT_SLOTS,
  fitsLevel,
  formatWait,
  nextSlot,
  slotPhase,
  slotsOn,
  taipeiTime,
} from "@/lib/event-schedule";

/** 台灣時間 → 頁面用的時間 */
const at = (iso: string) => taipeiTime(Date.parse(`${iso}:00+08:00`));
const next = (iso: string, level: number | null = null) => {
  const n = nextSlot(at(iso), level);
  return n && [n.slot.event, n.slot.day, n.slot.start, n.wait, n.daysAway];
};

it("換算台灣時間，跨日與跨年都對", () => {
  expect(taipeiTime(Date.parse("2026-12-31T16:30:00Z"))).toEqual({
    day: 5,
    minutes: 30,
    month: 1,
    date: 1,
  });
});

describe("slotPhase", () => {
  const [demonMon] = slotsOn(1);
  const [demonWed] = slotsOn(3);
  it("停止入場前都算進行中，之後才關閉", () => {
    expect(slotPhase(demonMon, at("2026-12-28T19:29"))).toBe("soon");
    expect(slotPhase(demonMon, at("2026-12-28T19:30"))).toBe("open");
    expect(slotPhase(demonMon, at("2026-12-28T19:49"))).toBe("open");
    expect(slotPhase(demonMon, at("2026-12-28T19:50"))).toBe("closed");
    expect(slotPhase(demonMon, at("2026-12-29T19:40"))).toBe("soon");
  });
  it("不知道何時停止入場的只說已開始", () => {
    expect(slotPhase(demonWed, at("2026-12-30T19:30"))).toBe("open");
    expect(slotPhase(demonWed, at("2026-12-30T19:31"))).toBe("began");
  });
});

describe("nextSlot", () => {
  it("還能進場的場次排在下一場前面", () => {
    expect(next("2026-12-28T19:45")).toEqual(["demon", 1, "19:30", 0, 0]);
    expect(next("2026-12-28T19:50")).toEqual(["band", 1, "21:00", 70, 0]);
  });
  it("跨日與跨週", () => {
    expect(next("2026-12-29T22:10")).toEqual(["demon", 3, "19:30", 1280, 1]);
    // 週六最後一場之後接週日
    expect(next("2027-01-02T23:59")).toEqual(["barbarian", 0, "19:00", 1141, 1]);
  });
  it("只挑等級符合的，沒有就回 null", () => {
    expect(next("2026-12-30T18:00", 50)).toEqual(["band", 3, "21:00", 180, 0]);
    expect(next("2026-12-28T12:00", 95)?.[0]).toBe("band");
    expect(next("2026-12-30T18:00", 12)).toBeNull();
  });
  it("任何時刻都算得出 0 到 7 天內的下一場", () => {
    const start = Date.parse("2026-12-28T00:00:00+08:00");
    for (let m = 0; m < 7 * 1440; m += 7) {
      const n = nextSlot(taipeiTime(start + m * 60_000), null)!;
      expect(n.wait).toBeGreaterThanOrEqual(0);
      expect((taipeiTime(start + m * 60_000).day + n.daysAway) % 7).toBe(n.slot.day);
    }
  });
});

it("蠻族入侵每個等級只有一場，60 級以下沒有", () => {
  const slots = EVENT_SLOTS.filter((s) => s.event === "barbarian");
  for (const lv of [60, 89, 90, 119, 120, 200])
    expect(slots.filter((s) => fitsLevel(s, lv))).toHaveLength(1);
  expect(slots.some((s) => fitsLevel(s, 59))).toBe(false);
});

it("倒數文字", () => {
  expect([formatWait(5), formatWait(90), formatWait(1500)]).toEqual([
    "5 分後",
    "1 小時 30 分後",
    "1 天 1 小時後",
  ]);
});
