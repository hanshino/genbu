// STAGE_FLAG_* 旗標翻譯，依 STAGE.INI 的 [DEFINE] 區塊註解。

export type StageFlagVariant = "safe" | "danger" | "restrict" | "info";

interface StageFlagMeta {
  label: string;
  variant: StageFlagVariant;
  /** 滑鼠 hover 補充說明，可空。 */
  hint?: string;
}

export const STAGE_FLAG_META: Record<string, StageFlagMeta> = {
  STAGE_FLAG_SAFE: { label: "安全區", variant: "safe" },
  STAGE_FLAG_NOFIGHT: { label: "禁止戰鬥", variant: "safe" },
  STAGE_FLAG_PK: { label: "可 PK", variant: "danger", hint: "玩家對戰開放" },
  STAGE_FLAG_NOPUNISH: { label: "死亡無懲罰", variant: "info" },
  STAGE_FLAG_NOPET: {
    label: "不可掛寵物",
    variant: "info",
    hint: "不能把寵物留在這裡練功；帶寵物進來沒問題",
  },
  STAGE_FLAG_NOBLOCK: { label: "可穿過人物", variant: "info", hint: "站在格子上的人和怪不會擋路" },
  STAGE_FLAG_FORCEDAYTIME: { label: "永遠白天", variant: "info" },
};

/** 遊戲沒照著做的旗標：註解寫「不允許擺攤」，但帶著它的成都市集照樣能擺。 */
const IGNORED_FLAGS = new Set(["STAGE_FLAG_NOBANTAIZI"]);

/** 旗標排序權重：安全 > 危險 > 限制 > 資訊。 */
const VARIANT_RANK: Record<StageFlagVariant, number> = {
  safe: 0,
  danger: 1,
  restrict: 2,
  info: 3,
};

export function parseStageFlags(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "0" && !IGNORED_FLAGS.has(s));
}

export function sortStageFlags(flags: string[]): string[] {
  return [...flags].sort((a, b) => {
    const va = STAGE_FLAG_META[a]?.variant ?? "info";
    const vb = STAGE_FLAG_META[b]?.variant ?? "info";
    if (va !== vb) return VARIANT_RANK[va] - VARIANT_RANK[vb];
    return a.localeCompare(b);
  });
}

export function stageFlagLabel(flag: string): string {
  return STAGE_FLAG_META[flag]?.label ?? flag;
}

export function stageFlagVariant(flag: string): StageFlagVariant {
  return STAGE_FLAG_META[flag]?.variant ?? "info";
}
