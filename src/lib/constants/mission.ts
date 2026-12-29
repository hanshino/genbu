/** missions.group_id 對應任務視窗的分頁。 */
const MISSION_GROUP_LABELS: Record<number, string> = {
  1: "劇情",
  2: "一般",
  3: "拜師",
  4: "英雄",
  5: "連段",
  6: "家族",
  7: "戀人",
  8: "其他",
};

export function missionGroupLabel(groupId: number | null): string {
  if (groupId == null) return "未分類";
  return MISSION_GROUP_LABELS[groupId] ?? `分組 ${groupId}`;
}

/** missions.cycle_time：1 每日、2 每週；null 表示不會重置。 */
export function missionCycleLabel(cycleTime: number | null): string | null {
  if (cycleTime == null) return null;
  if (cycleTime === 1) return "每日";
  if (cycleTime === 2) return "每週";
  return "可重複";
}
