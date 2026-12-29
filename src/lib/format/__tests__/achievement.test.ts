import { it, expect } from "vitest";
import { formatReward } from "../achievement";

// reward_type 語意見 spec §2.1（已用真實資料實證）
it.each<[string, number, number, number, string | null, ReturnType<typeof formatReward>]>([
  ["無獎勵", 0, 0, 0, null, null],
  ["貨幣", 1, 7, 10, "成就貨幣", { label: "成就貨幣 ×10" }],
  ["道具", 2, 24086, 50, "百萬官幣", { label: "百萬官幣 ×50", href: "/items/24086" }],
  ["道具查不到名稱", 2, 99999, 1, null, { label: "#99999 ×1", href: "/items/99999" }],
  ["經驗值", 3, 1, 500000, null, { label: "經驗值 ×500,000" }],
  ["被動技能", 5, 1183, 1, "物攻增加", { label: "物攻增加", href: "/skills/1183" }],
  ["被動技能 +N 級", 5, 1183, 2, "物攻增加", { label: "物攻增加 +2 級", href: "/skills/1183" }],
  ["未知類型", 4, 123, 2, null, { label: "獎勵 #4（#123 ×2）" }],
])("成就獎勵：%s", (_label, rewardType, rewardId, rewardAmount, rewardName, expected) => {
  expect(formatReward({ rewardType, rewardId, rewardAmount, rewardName })).toEqual(expected);
});
