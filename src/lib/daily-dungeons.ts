// 每日副本清單。任務資料沒有「哪些是副本」的標記，入口與等級散在對話裡，所以人工整理；
// 場景圖是 public/events/{id}.webp，由 scripts/event-scenes/build.mjs 產生。

export interface DungeonEntry {
  /** missions.id */
  id: number;
  name: string;
  level: number;
  map: string;
  npc: string;
  rewardId?: number;
  /** content/guides 的 slug */
  guide?: string;
}

export const DAILY_DUNGEONS: DungeonEntry[] = [
  { id: 18901, name: "雲夢湖底", level: 20, map: "雲夢湖東", npc: "雲夢湖底調查", rewardId: 31014 },
  {
    id: 18902,
    name: "檀泉冰窖",
    level: 30,
    map: "檀泉別苑後園",
    npc: "檀泉冰窖調查",
    rewardId: 31015,
  },
  {
    id: 18903,
    name: "無牙機關陣",
    level: 45,
    map: "天外天境",
    npc: "無牙機關調查",
    rewardId: 31016,
    guide: "dungeon-wuya",
  },
  { id: 18904, name: "峨嵋禁地", level: 60, map: "歸雲道", npc: "峨嵋禁地調查", rewardId: 31017 },
  {
    id: 18906,
    name: "凌霄閣",
    level: 65,
    map: "凌霄閣入口",
    npc: "凌霄閣調查",
    rewardId: 31019,
    guide: "dungeon-lingxiao",
  },
  {
    id: 18905,
    name: "木人巷",
    level: 75,
    map: "少林寺",
    npc: "木人巷調查",
    rewardId: 31018,
    guide: "dungeon-muren",
  },
  {
    id: 18909,
    name: "玄謎窟",
    level: 85,
    map: "無名村",
    npc: "玄謎窟調查",
    rewardId: 31022,
    guide: "dungeon-xuanmi",
  },
  {
    id: 18907,
    name: "十八層地獄",
    level: 90,
    map: "閻王門",
    npc: "十八地獄調查",
    rewardId: 31020,
    guide: "dungeon-hell",
  },
  { id: 18908, name: "青龍聖獸", level: 120, map: "龍虎山", npc: "青龍聖獸調查", rewardId: 31021 },
  { id: 18910, name: "日迷境", level: 120, map: "玄冰頂", npc: "謎樣說書人", rewardId: 31610 },
  { id: 18911, name: "月迷境", level: 120, map: "玄冰頂", npc: "謎樣說書人", rewardId: 31609 },
  { id: 18912, name: "曌迷境", level: 120, map: "玄冰頂", npc: "朱雀聖女" },
  {
    id: 18926,
    name: "謎霧之森",
    level: 160,
    map: "曼陀羅城",
    npc: "近衛隊長‧葵",
    rewardId: 31765,
    guide: "dungeon-mistforest",
  },
  {
    id: 18927,
    name: "深森秘徑",
    level: 170,
    map: "月泉之森",
    npc: "深森校尉",
    rewardId: 31755,
    guide: "dungeon-deepforest",
  },
  {
    id: 18928,
    name: "七星迷陣",
    level: 175,
    map: "天靈道院",
    npc: "天師道長",
    rewardId: 32402,
    guide: "dungeon-sevenstar",
  },
  {
    id: 18929,
    name: "神武禁地",
    level: 180,
    map: "玄天之境",
    npc: "神武劍仕",
    rewardId: 32407,
    guide: "dungeon-shenwu",
  },
  {
    id: 18935,
    name: "雲夢湖底深淵",
    level: 180,
    map: "雲夢湖東",
    npc: "霈溪",
    rewardId: 34196,
    guide: "dungeon-yunmeng",
  },
  { id: 18936, name: "機關木人巷", level: 180, map: "少林寺", npc: "靜悠和尚" },
  {
    id: 18932,
    name: "烈漠禁地",
    level: 200,
    map: "曼陀羅城",
    npc: "曼陀羅禁衛",
    rewardId: 32830,
    guide: "dungeon-liemo",
  },
  {
    id: 18933,
    name: "極淵寒獄",
    level: 200,
    map: "極之淵",
    npc: "裏暗部探子",
    rewardId: 32834,
    guide: "dungeon-jiyuan",
  },
  {
    id: 18938,
    name: "飄渺秘境",
    level: 200,
    map: "三清虛境",
    npc: "皇室禁衛",
    rewardId: 32853,
    guide: "dungeon-piaomiao",
  },
  {
    id: 18939,
    name: "陰靈絕域",
    level: 200,
    map: "荒塚群",
    npc: "神秘道人",
    rewardId: 32859,
    guide: "dungeon-yinling",
  },
  {
    id: 18940,
    name: "夢影迷境",
    level: 200,
    map: "玄天之境",
    npc: "迷境守護者",
    rewardId: 32862,
    guide: "dungeon-mengying",
  },
  {
    id: 18941,
    name: "荒漠遺跡",
    level: 200,
    map: "塞外沙漠東",
    npc: "老叟‧莫歸",
    rewardId: 32865,
    guide: "dungeon-huangmo",
  },
];

/** 天外天境的家族特使，每天可解。 */
export const CLAN_MISSIONS: { id: number; name: string }[] = [
  { id: 10350, name: "行腳郊遊趣" },
  { id: 10351, name: "團結力量大" },
  { id: 10352, name: "勇闖曌迷境" },
  { id: 17101, name: "大家一起挖" },
  { id: 17102, name: "抓狂怪獸抓抓抓" },
  { id: 17103, name: "家族比武大賽" },
];

/** 神武玄天塔各段的等級門檻 */
export const TOWER_LEVELS = [70, 80, 100, 120, 140, 160];

/** 副本列表的等級分段，由高到低 */
export const DUNGEON_BANDS: { min: number; max: number; label: string }[] = [
  { min: 200, max: 200, label: "Lv200" },
  { min: 160, max: 180, label: "Lv160–180" },
  { min: 120, max: 120, label: "Lv120" },
  { min: 1, max: 90, label: "Lv20–90" },
];
