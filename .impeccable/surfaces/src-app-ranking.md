---
version: 1
slug: "src-app-ranking"
primary_target: "src/app/ranking"
related_targets: []
---

# 排行榜（/ranking）

模式：Operate。玩家在桌機第二視窗或手機上查「我這個流派、這個等級，哪件座騎／背飾／飾品傷害加最多」。

## 任務與內容
- 預設是戰鬥公式排行（`src/lib/combat-score/`）：選流派（8 類 → 21 流派，一律選到流派）、角色等級（60–200 每 10 級），目標是同等級段代表怪（第一版自動，不給選）。
- 分數 = 這個部位穿這件比空著，每下期望傷害的提升，佔參考角色傷害的 %；預設假設打得中，命中不加分。
- 舊的權重排法（配方、滑桿、門檻、我的配方、血量／閃躲）收進「自訂權重」模式，舊網址 `?preset=` / `?weights=` 直接進該模式；LINE bot 權重不動。
- 每列：名次、圖示、名稱、等級、基準線長條、提升 %、主要屬性；點開看主力招、物攻／內勁與每下傷害前後、跟參考那件差多少、命中不加分的提醒。

## Direction contract
THESIS: 分數永遠對著一條看得見的基準線：參考角色身上那件裝備就在榜上，金底標出，其他每件的長條從它往兩邊長。拒絕「側欄塞滿滑桿 + 一欄沒有單位的分數」的排行榜預設。
OWN-WORLD: 江湖案頭（DESIGN.md）：宣紙底、冷墨字、宋體標題、黑體資料、等寬數字；celadon 是比參考好的長條，border 色是比參考差的長條，gilt 金底 + 墨色直線是基準線；朱砂只用在品牌印、目前分頁與 focus。
STORY: 玩家先看到自己的情境（流派、等級、參考角色），再看到榜上第一名比參考那件多幾 %，點開確認是哪個面板變了；想自己調權重的人從左欄底部切到自訂權重。
FIRST VIEWPORT: 桌機左欄 18–19rem：頁名、類型／流派選單、等級、目標怪摘要，下面參考角色卡（配點、物攻／內勁、命中 vs 需要、每下傷害、身上參考裝備），最底「改用自訂權重排」；右側部位分頁（座騎／背飾／左飾／中飾／右飾）+ 等級篩選，表佔滿剩下寬度，前 10 列在首屏，參考那件金底。手機：左欄縮成頂部一行摘要可展開，表只留名次、名稱、提升 %、長條。
FORM: 基準線帳本，自己的清單第 4 名（共 7）；seed: d4029b4d50998ba5（surface operate roll，dealt 4/5/7）。簽名動作：換流派或等級時列移到新名次（FLIP，保留列身分），基準線那件一直標著。
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
