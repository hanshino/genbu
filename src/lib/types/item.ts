export interface Item {
  id: number;
  name: string;
  note: string | null;
  type: string | null;
  /** 穿戴部位（items.equip_slot），飾品用來分左飾 / 中飾 / 右飾。 */
  equip_slot: string | null;
  summary: string | null;
  level: number;
  weight: number;
  hp: number;
  mp: number;
  /** hp / mp 的單位：2 = 回復上限的 %，3 = 提高上限的 %，其他 = 固定值。 */
  hp_flag: number | null;
  mp_flag: number | null;
  str: number;
  pow: number;
  vit: number;
  dex: number;
  agi: number;
  wis: number;
  atk: number;
  matk: number;
  def: number;
  mdef: number;
  dodge: number;
  uncanny_dodge: number;
  critical: number;
  hit: number;
  speed: number;
  attack_speed: number;
  fire: number;
  water: number;
  thunder: number;
  tree: number;
  freeze: number;
  min_damage: number;
  max_damage: number;
  min_pdamage: number;
  max_pdamage: number;
  picture: number;
  icon: number;
  value: number;
  durability: number;
}

/** 交易與存放的限制旗標，1 = 有限制。 */
export interface ItemFlags {
  no_trade: number;
  no_store: number;
  no_drop: number;
  /** 不能賣給商店。 */
  no_shop: number;
  /** 角色死亡時不會掉。 */
  dead_no_drop: number;
}

// item_rand.id 在 DB schema 為 varchar(255)，存放的是道具 ID 的字串形式
export interface ItemRand {
  id: string;
  attribute: string;
  max: number;
  min: number;
  rate: number;
  /** ITEM_BONUS_*；"0" 是「沒抽到」。 */
  token?: string;
}

/** 一件裝備產生時決定的兩個次數，都是範圍。 */
export interface ItemRollCounts {
  /** 抽幾條隨機屬性；沒有資料時為 null。 */
  randomLines: { min: number; max: number } | null;
  /** 煉化次數；max 為 0 就是不能煉化。 */
  refineSlots: { min: number; max: number };
}
