import { getDb } from "@/lib/db";
import { DAILY_DUNGEONS, type DungeonEntry } from "@/lib/daily-dungeons";
import { getItemIconMap, type EntityImage } from "@/lib/queries/images";

export interface RewardItem {
  id: number;
  name: string;
  image: EntityImage | null;
}

export interface DailyDungeon extends DungeonEntry {
  reward: RewardItem | null;
}

/** 每日副本，等級高的在前。 */
export function getDailyDungeons(): DailyDungeon[] {
  const ids = DAILY_DUNGEONS.flatMap((d) => d.rewardId ?? []);
  const rows = getDb()
    .prepare(`SELECT id, name FROM items WHERE id IN (${ids.map(() => "?").join(",")})`)
    .all(...ids) as { id: number; name: string }[];
  const names = new Map(rows.map((r) => [r.id, r.name]));
  const icons = getItemIconMap(ids);
  return DAILY_DUNGEONS.map((d) => {
    const name = d.rewardId ? names.get(d.rewardId) : undefined;
    return {
      ...d,
      reward:
        d.rewardId && name ? { id: d.rewardId, name, image: icons.get(d.rewardId) ?? null } : null,
    };
  }).sort((a, b) => b.level - a.level);
}

export interface CollectionQuest {
  id: number;
  name: string;
  npc: string | null;
  minLevel: number;
  maxLevel: number;
  exp: number;
  qty: number;
  item: RewardItem;
}

/** 收集委託：任務編號 18001–18092，每日可接、交固定材料換經驗。 */
const COLLECTION_MIN = 18001;
const COLLECTION_MAX = 18092;

/** 收集委託，經驗多的在前。 */
export function getCollectionQuests(): CollectionQuest[] {
  // mission_requirements op 4 是等級條件：a0 = 4 下限、a0 = 3 上限
  const rows = getDb()
    .prepare(
      `SELECT m.id, m.name,
              (SELECT MAX(a1) FROM mission_requirements WHERE mission_id = m.id AND op = 4 AND a0 = 4) AS minLevel,
              (SELECT MIN(a1) FROM mission_requirements WHERE mission_id = m.id AND op = 4 AND a0 = 3) AS maxLevel,
              (SELECT qty FROM mission_rewards WHERE mission_id = m.id AND reward_type = 'exp' ORDER BY id LIMIT 1) AS exp,
              t.ref_id AS itemId, t.qty AS qty, i.name AS itemName,
              (SELECT s.name FROM mission_events e JOIN npc_strings s ON s.id = e.npc_name_id
                WHERE e.mission_id = m.id AND e.event = 'accept' ORDER BY e.id LIMIT 1) AS npc
       FROM missions m
       JOIN mission_rewards t ON t.id =
            (SELECT MIN(id) FROM mission_rewards WHERE mission_id = m.id AND reward_type = 'take_item')
       JOIN items i ON i.id = t.ref_id
       WHERE m.id BETWEEN ? AND ?
       ORDER BY exp DESC, m.id`,
    )
    .all(COLLECTION_MIN, COLLECTION_MAX) as (Omit<CollectionQuest, "item"> & {
    itemId: number;
    itemName: string;
  })[];
  const icons = getItemIconMap(rows.map((r) => r.itemId));
  return rows.map(({ itemId, itemName, ...q }) => ({
    ...q,
    item: { id: itemId, name: itemName, image: icons.get(itemId) ?? null },
  }));
}
