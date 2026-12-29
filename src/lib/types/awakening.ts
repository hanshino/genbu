/** 覺醒到 +N 這一階要付出什麼，以及到了 +N 時裝備共有哪些加成。 */
export interface AwakeningStage {
  /** +1 ~ +20 */
  stage: number;
  /** 此階金錢成本 */
  money: number;
  /** 主要使用的覺醒符 id */
  materialId: number;
  /** 覺醒符中文名（從 items 表 join 出來） */
  materialName: string;
  /** 此階消耗符數量 */
  materialAmount: number;
  /** 成功率（0~1，不是百分比） */
  successProb: number;
  /** +N 時的總加成：主屬性，加上到此階為止解鎖的額外屬性。 */
  bonuses: AwakeningBonus[];
}

export interface AwakeningBonus {
  /** ITEM_BONUS_DEF / ITEM_BONUS_ATK / ... */
  bonusType: string;
  /** 中文標籤（防禦 / 物攻 / ...） */
  label: string;
  /** 加值大小（DB 原值是字串，這裡轉成 number） */
  value: number;
}

export interface AwakeningPath {
  /** 覺醒類別，取自配方名稱，例：`40單手武器` */
  prefix: string;
  /** 階數依裝備而定（上限 +1、+7、+10 或 +20）。 */
  stages: AwakeningStage[];
}
