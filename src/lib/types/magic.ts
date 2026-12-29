// magic table 行型別（對齊 tthol.sqlite PRAGMA）
// PK 為複合鍵 (id, level) — 每個技能展開為多筆 level 行。

export interface Magic {
  id: number;
  level: number;
  name: string;
  icon: string | null;
  clan: string | null;
  clan2: string | null;
  target: string | null;
  help: string | null;
  cast_effect: number | null;
  range: number | null;
  spend_mp: number | null;
  break_prob: number | null;
  stun: number | null;
  status_param: string | null;
  extra_status: number | null;
  time: number | null;
  group: number | null;
  order: number | null;
  func_dmg: number | null;
  func_dmg_p1: number | null;
  func_dmg_p2: number | null;
  func_dmg_p3: number | null;
  func_dmg_p4: number | null;
  func_dmg_p5: number | null;
  func_hit: number | null;
  func_hit_p1: number | null;
  skill_type: number | null;
  teacher: number | null;
  func_case: number | null;
  func_case_p1: number | null;
  func_case_p2: number | null;
  func_case_p3: number | null;
  func_case_p4: number | null;
  func_case_p5: number | null;
  pk_disable: number | null;
  attrib: number | null;
  status_prob: number | null;
  recharge_time: number | null;
  hit_range: string | null;
  recharge_effect: number | null;
  spend_flag: number | null;
  spend_hp: number | null;
  exclude: number | null;
  pet_id: number | null;
  confine_state: number | null;
  cd_time: number | null;
  trigger_id: number | null;
}

// 列表頁投影：每個 skill 一列，依 (id, name) 分組。
// DB 裡同一個 id 可能塞了多個毫不相關的技能（極端如 id=553 有 32 個），
// 只靠 id 會混到別的技能；firstLevel 是此技能的最低等級，用來當 URL 上的 disambiguator。
export interface MagicSummary {
  id: number;
  name: string;
  firstLevel: number;
  maxLevel: number;
  clan: string | null;
  clan2: string | null;
  skill_type: number | null;
  attrib: number | null;
  target: string | null;
  // 以下數值皆取自該技能最高等級（maxLevel）那一列。
  spend_mp: number | null;
  spend_flag: number | null;
  recharge_time: number | null;
  stun: number | null;
  time: number | null;
  func_hit_p1: number | null;
  status_prob: number | null;
  range: number | null;
}
