// magic.target 作用目標：TARGET_* 字串
// ENEMY / ENEMYEX 依 client 的施放判斷：前者以指定的敵人或地面為中心，後者以施放者自己為中心。
// GROUP 依技能說明「畫面上全隊成員」。

export const MAGIC_TARGET_LABELS: Record<string, string> = {
  TARGET_ENEMYTARGET: "單體敵人",
  TARGET_ENEMY: "指定範圍敵人",
  TARGET_ENEMYEX: "自身周圍敵人",
  TARGET_PASSIVE: "被動",
  TARGET_SELF: "自身",
  TARGET_ALLY: "友軍",
  TARGET_GROUP: "全隊",
  TARGET_GROUP_ONE: "一名隊員",
  TARGET_SIEGE_GROUND: "攻城地面",
  TARGET_LOVE: "情侶",
};

export const MAGIC_TARGET_ORDER: readonly string[] = [
  "TARGET_ENEMYTARGET",
  "TARGET_ENEMY",
  "TARGET_ENEMYEX",
  "TARGET_GROUP",
  "TARGET_GROUP_ONE",
  "TARGET_SELF",
  "TARGET_ALLY",
  "TARGET_PASSIVE",
  "TARGET_SIEGE_GROUND",
  "TARGET_LOVE",
];

export function magicTargetLabel(target: string | null | undefined): string {
  if (!target) return "—";
  return MAGIC_TARGET_LABELS[target] ?? target;
}
