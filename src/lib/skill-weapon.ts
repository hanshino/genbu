import { SKILL_TYPE_WEAPONS } from "@/configs/stat-sim-damage";
import { ITEM_TYPE_LABELS } from "@/lib/constants/item-types";
import type { Magic } from "@/lib/types/magic";

/** 施放時要拿的武器（「刀」「空手或手套」「手甲，左手拿暗器」）；被動與不限武器的為 null。 */
export function skillWeaponText(skill: Pick<Magic, "skill_type" | "target">): string | null {
  if (skill.target === "TARGET_PASSIVE" || skill.skill_type == null) return null;
  const rule = SKILL_TYPE_WEAPONS[skill.skill_type];
  if (!rule) return null;
  const right = rule.right.map((type) => (type === null ? "空手" : ITEM_TYPE_LABELS[type]));
  const text =
    right.length > 1 ? `${right.slice(0, -1).join("、")}或${right[right.length - 1]}` : right[0];
  return rule.left ? `${text}，左手拿${ITEM_TYPE_LABELS[rule.left]}` : text;
}
