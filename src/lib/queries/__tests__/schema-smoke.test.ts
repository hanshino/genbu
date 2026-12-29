import { describe, it, expect } from "vitest";
import { getDb } from "@/lib/db";
import * as achievements from "../achievements";
import { getAwakeningPath } from "../awakening";
import * as compound from "../compound";
import { getItemDialogueSources } from "../dialogue-rewards";
import * as doll from "../doll";
import * as heroes from "../heroes";
import * as images from "../images";
import * as items from "../items";
import * as magic from "../magic";
import { getMeridianData } from "../meridian";
import * as messages from "../messages";
import * as logic from "../mission-logic";
import * as missions from "../missions";
import * as spawns from "../monster-spawns";
import * as monsters from "../monsters";
import * as mystery from "../mystery";
import * as shops from "../shops";
import * as stages from "../stages";
import { getStatSimData, getStatSimWindows } from "../stat-sim";
import { getStatusById } from "../status";

/**
 * Schema 冒煙測試：better-sqlite3 在 `.prepare()` 當下就編譯 SQL，欄位／資料表改名會當場 throw。
 * 把每支查詢函式（含會組出不同 SQL 的分支）跑一次，只看「不 throw」；回傳值由各檔自己的測試負責。
 *
 * id 都是 tthol.sqlite 裡真的存在的：空陣列或查無的 id 會提早 return、跳過 prepare，就守不到 schema。
 */
const ITEM = 20001; // 有 item_rand、shop_sells
const MONSTER = 5011; // 有 elemental、drop_item
const SKILL = { id: 5, name: "推宮活血", firstLevel: 1 };
const MISSION = 1; // mission_refs 同時有道具與地圖，且有對話
const MISSION_WITH_LOGIC = 801; // accept/complete/requirements/rewards/deliveries 都有
const BOX = 24221; // 魂回禮盒
const ITEM_IN_BOX = 28154; // 賞善輕功丹
const MYSTERY_BOX = 31014; // 雲夢湖底寶箱
const MYSTERY_HIDDEN = 32862; // 夢影迷境寶箱：has_data = 0
const CORE_MATERIAL = 25320;

const CALLS: Record<string, () => unknown> = {
  getAchievementCategories: () => achievements.getAchievementCategories(),
  getAchievementsByCategory: () => achievements.getAchievementsByCategory(1),
  getAchievementsWithRewards: () => achievements.getAchievementsWithRewards(),
  searchAchievements: () => achievements.searchAchievements("初"),

  getAwakeningPath: () => getAwakeningPath(20191),

  getCompoundGroups: () => compound.getCompoundGroups(),
  getCompoundGroupById: () => compound.getCompoundGroupById(70),
  getCompoundById: () => compound.getCompoundById(10001),
  getCompoundsByGroup: () => compound.getCompoundsByGroup(70),
  getCompoundsByType: () => compound.getCompoundsByType("ITEM_COMPOUND_EQUIPMENT"),
  getCompoundsByCoreMaterial: () => compound.getCompoundsByCoreMaterial(CORE_MATERIAL),
  getCompoundsByGroupEnriched: () => compound.getCompoundsByGroupEnriched(70),
  getAllCompoundGroupsWithStats: () => compound.getAllCompoundGroupsWithStats(),
  getCompoundUsesForItem: () => compound.getCompoundUsesForItem(CORE_MATERIAL),
  getEquipmentEnhancementsForItemType: () => compound.getEquipmentEnhancementsForItemType("刀"),
  getCompoundSourcesForItem: () => compound.getCompoundSourcesForItem(21911),

  "getItems 預設": () => items.getItems(),
  "getItems search 數字": () => items.getItems({ search: String(ITEM) }),
  "getItems search 文字": () => items.getItems({ search: "銀兩" }),
  "getItems type": () => items.getItems({ type: "HORSE" }),
  "getItems sort level": () => items.getItems({ sortBy: "level", sortDir: "asc" }),
  "getItems sort weight": () => items.getItems({ sortBy: "weight", sortDir: "desc" }),
  "getItems sort id": () => items.getItems({ sortBy: "id", sortDir: "asc" }),
  getItemById: () => items.getItemById(ITEM),
  getItemRands: () => items.getItemRands(String(ITEM)),
  getItemsByType: () => items.getItemsByType("HORSE"),
  getItemsByIds: () => items.getItemsByIds([ITEM]),
  getItemRandsByIds: () => items.getItemRandsByIds([ITEM]),

  getItemIcon: () => images.getItemIcon(ITEM),
  getItemIconMap: () => images.getItemIconMap([ITEM]),
  getNpcImage: () => images.getNpcImage(MONSTER),
  getNpcImageMap: () => images.getNpcImageMap([MONSTER]),

  getHeroes: () => heroes.getHeroes(),
  getHeroById: () => heroes.getHeroById(1),
  getHeroCombinationsForHero: () => heroes.getHeroCombinationsForHero(1),

  "getSkills 預設": () => magic.getSkills(),
  "getSkills search 數字": () => magic.getSkills({ search: String(SKILL.id) }),
  "getSkills search 文字": () => magic.getSkills({ search: SKILL.name }),
  "getSkills clan": () => magic.getSkills({ clan: "CLASS_CHILD" }),
  "getSkills target": () => magic.getSkills({ target: "TARGET_ALLY" }),
  "getSkills skillType": () => magic.getSkills({ skillType: 6 }),
  "getSkills sort maxLevel": () => magic.getSkills({ sortBy: "maxLevel", sortDir: "desc" }),
  "getSkills sort id": () => magic.getSkills({ sortBy: "id", sortDir: "asc" }),
  getSkillById: () => magic.getSkillById(SKILL.id),
  getSkillRow: () => magic.getSkillRow(SKILL.id, 1),
  getSkillGroup: () => magic.getSkillGroup(SKILL.id, SKILL.name),
  getSkillsByClan: () => magic.getSkillsByClan("CLASS_CHILD"),
  "getSkillsByClan exclude": () => magic.getSkillsByClan("CLASS_CHILD", SKILL),
  getDistinctClans: () => magic.getDistinctClans(),
  getDistinctTargets: () => magic.getDistinctTargets(),
  getDistinctSkillTypes: () => magic.getDistinctSkillTypes(),
  getSkillHitInfoBatch: () => magic.getSkillHitInfoBatch([SKILL]),

  getMissionDialogue: () => messages.getMissionDialogue(MISSION),
  getMessageNode: () => messages.getMessageNode(1, 1),

  getMissionLogic: () => logic.getMissionLogic(MISSION_WITH_LOGIC),
  getItemBoxRewards: () => logic.getItemBoxRewards(BOX),
  getBoxItemIds: () => logic.getBoxItemIds([BOX, ITEM_IN_BOX]),
  getItemBoxContents: () => logic.getItemBoxContents(BOX),
  getBoxesContainingItem: () => logic.getBoxesContainingItem(ITEM_IN_BOX),
  getMissionsRewardingItem: () => logic.getMissionsRewardingItem(BOX),
  getMissionsTakingItem: () => logic.getMissionsTakingItem(24220),
  getHeroTokenSources: () => logic.getHeroTokenSources(1),

  "getItemDialogueSources NPC": () => getItemDialogueSources(21204),
  "getItemDialogueSources 地圖": () => getItemDialogueSources(28332),
  "getItemDialogueSources 兌換": () => getItemDialogueSources(24200),

  getMysteryBoxInfo: () => mystery.getMysteryBoxInfo(MYSTERY_BOX),
  getMysteryBoxInfoMap: () => mystery.getMysteryBoxInfoMap([MYSTERY_BOX, MYSTERY_HIDDEN]),
  getMysteryContents: () => mystery.getMysteryContents(MYSTERY_BOX),
  "getMysteryContents has_data=0": () => mystery.getMysteryContents(MYSTERY_HIDDEN),
  getMysterySources: () => mystery.getMysterySources(24004),

  getAllMissionGroupStats: () => missions.getAllMissionGroupStats(),
  getAllMissionListItems: () => missions.getAllMissionListItems(),
  getMissionDetail: () => missions.getMissionDetail(MISSION),
  getMissionsUsingItem: () => missions.getMissionsUsingItem(20007),

  getStagesForMonster: () => spawns.getStagesForMonster(MONSTER),
  getStagesForMonsters: () => spawns.getStagesForMonsters([MONSTER]),
  getMonstersAtStage: () => spawns.getMonstersAtStage("stage", 1),
  getTrainingSpots: () => spawns.getTrainingSpots(80),

  getMonstersByDropItem: () => monsters.getMonstersByDropItem(26024),
  "getMonsters 預設": () => monsters.getMonsters(),
  "getMonsters search 數字": () => monsters.getMonsters({ search: String(MONSTER) }),
  "getMonsters search 文字": () => monsters.getMonsters({ search: "波波鼠" }),
  "getMonsters type": () => monsters.getMonsters({ type: 14 }),
  "getMonsters elemental": () => monsters.getMonsters({ elemental: "無" }),
  "getMonsters hasDrop": () => monsters.getMonsters({ hasDrop: true }),
  "getMonsters isNormal": () => monsters.getMonsters({ isNormal: true }),
  "getMonsters sort level": () => monsters.getMonsters({ sortBy: "level", sortDir: "asc" }),
  "getMonsters sort hp": () => monsters.getMonsters({ sortBy: "hp", sortDir: "desc" }),
  "getMonsters sort id": () => monsters.getMonsters({ sortBy: "id", sortDir: "asc" }),
  getMonsterById: () => monsters.getMonsterById(MONSTER),
  getDropsForMonster: () => monsters.getDropsForMonster(MONSTER),
  getDistinctMonsterTypes: () => monsters.getDistinctMonsterTypes(),
  getDistinctElementals: () => monsters.getDistinctElementals(),

  getShops: () => shops.getShops(),
  getShopDetail: () => shops.getShopDetail(9),
  getShopsSellingItem: () => shops.getShopsSellingItem(ITEM),

  getAllStageNames: () => stages.getAllStageNames(),
  getAllStageGroupStats: () => stages.getAllStageGroupStats(),
  getAllStageListItems: () => stages.getAllStageListItems(),
  "getStageDetail 同群組地圖": () => stages.getStageDetail(1),
  "getStageDetail appear_map": () => stages.getStageDetail(25),
  getMissionsAtStage: () => stages.getMissionsAtStage(1),

  getStatusById: () => getStatusById(1),
  getMeridianData: () => getMeridianData(),
  getStatSimData: () => getStatSimData(),
  getStatSimWindows: () => getStatSimWindows(),

  getDollSlots: () => doll.getDollSlots(),
  getDollRules: () => doll.getDollRules(),
  getDollLooks: () => doll.getDollLooks("m", "right"),
  getDollLookByItem: () => doll.getDollLookByItem("m", 22082),
  getDollDefaults: () => doll.getDollDefaults("f"),
  getDollFrames: () => doll.getDollFrames("f", Object.values(doll.getDollBase("f"))),
  getDollHairColors: () => doll.getDollHairColors("f"),
  getItemDoll: () => doll.getItemDoll(22082),
};

describe("schema smoke", () => {
  it("每支查詢函式的 SQL 都能在目前的 tthol.sqlite 編譯並執行", () => {
    const failures: string[] = [];
    for (const [name, call] of Object.entries(CALLS)) {
      try {
        call();
      } catch (error) {
        failures.push(`${name}: ${String(error)}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it("上游解析出來的資料表與 view 都在", () => {
    const names = getDb()
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')")
      .pluck()
      .all();
    expect(names).toEqual(
      expect.arrayContaining([
        "trigger_ops",
        "op_defs",
        "dialogue_edges",
        "dialogue_rewards",
        "npc_strings",
        "map_event_ops",
        "map_events",
        "magic_prereqs",
        "char_levels",
        "v_mission_overview",
        "v_item_mystery",
        "v_map_event_bindings",
        "v_npc_exchange_rewards",
        "v_npc_string_npcs",
      ]),
    );
  });
});
