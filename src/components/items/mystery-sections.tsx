import Link from "next/link";
import { ChevronDownIcon, LockIcon } from "lucide-react";
import { ItemIcon } from "@/components/common/item-icon";
import { EntityPortrait } from "@/components/common/entity-portrait";
import { LinkListRow } from "@/components/common/link-list";
import { linkClass } from "@/components/common/reward-view";
import { ItemSubSection } from "@/components/items/item-section-group";
import { MysteryTable, type MysteryTableRow } from "@/components/items/mystery-table";
import { SaleBadge } from "@/components/items/sale-badge";
import { ShowMoreList } from "@/components/common/capped-list";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatProb } from "@/lib/format-prob";
import { getJackpots, JACKPOT_NAMED, jackpotNames } from "@/lib/mystery-jackpot";
import type { MysteryBoxContents, MysteryBoxInfo, MysteryEntry, MysterySource } from "@/lib/types/mystery";

// 隨機寶箱（mystery_boxes）：依權重隨機抽，和對話開啟的 item_box_rewards 分開呈現。

const RARE_BELOW = 0.01;

/** 「每次開出 N 樣」；min ≠ max 時「每次開出 2–4 樣」。 */
export function formatDrop(info: Pick<MysteryBoxInfo, "minDrop" | "maxDrop">): string | null {
  const { minDrop: min, maxDrop: max } = info;
  if (min == null && max == null) return null;
  if (min == null || max == null || min === max) return `每次開出 ${min ?? max} 樣`;
  return `每次開出 ${min}–${max} 樣`;
}

const HIDDEN_NOTE = "此寶箱內容由伺服器決定，客戶端資料未公開";

function contentsNote({ hasData, announcedOn }: MysteryBoxInfo): string | undefined {
  if (!hasData) return undefined;
  return announcedOn
    ? `機率取自官方網站 ${announcedOn} 的公告。公告只寫道具名稱，遇到同名道具時連結可能指到另一件。`
    : "機率為單次抽取的機率，依客戶端資料計算；每次開出多樣時，每一樣各自依此機率抽出。";
}

function entryName(e: MysteryEntry): { node: React.ReactNode; text: string; icon: React.ReactNode } {
  if (e.rewardType === "item") {
    const name = e.itemName ?? `道具 #${e.refId}`;
    return {
      icon: <ItemIcon image={e.itemIcon} alt={name} className="size-6" />,
      node: (
        <Link href={`/items/${e.refId}`} className={linkClass}>
          {name}
        </Link>
      ),
      text: name,
    };
  }
  const name = e.heroName ?? `英雄符令 #${e.refId}`;
  return {
    icon: <EntityPortrait image={null} alt={name} size="sm" className="size-6 [&>svg]:size-3.5" />,
    node:
      e.heroId != null ? (
        <span className="inline-flex items-baseline gap-1.5">
          <Link href={`/heroes/${e.heroId}`} className={linkClass}>
            {name}
          </Link>
          <span className="text-muted-foreground">英雄符令</span>
        </span>
      ) : (
        <span className="font-medium">{name}</span>
      ),
    text: e.heroName ? `${e.heroName} 英雄符令` : name,
  };
}

/** 禮盒頁名稱下面那一行：大獎是什麼、機率多少。 */
export function BoxJackpots({ contents }: { contents: MysteryBoxContents }) {
  const jackpots = getJackpots(contents.entries);
  if (jackpots.length === 0) return null;
  const prob = <span className="font-mono text-muted-foreground tabular-nums">{formatProb(jackpots[0].prob)}</span>;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 py-1 text-sm">
      <span className="text-muted-foreground">大獎</span>
      {jackpots.length > JACKPOT_NAMED ? (
        <span className="inline-flex items-center gap-2 font-medium">
          {jackpotNames(jackpots)}
          {prob}
        </span>
      ) : (
        jackpots.map((e) => {
          const n = entryName(e);
          return (
            <span key={e.seq} className="inline-flex items-center gap-2 font-medium">
              {n.icon}
              {n.node}
              {e.qty > 1 && <span className="font-mono text-xs text-muted-foreground">×{e.qty}</span>}
              {prob}
            </span>
          );
        })
      )}
    </div>
  );
}

function HiddenNote() {
  return (
    <p className="flex items-center gap-2 rounded-lg border border-dashed border-border/60 bg-muted/20 px-3 py-2.5 text-sm text-muted-foreground">
      <LockIcon className="size-4 shrink-0" aria-hidden />
      {HIDDEN_NOTE}
    </p>
  );
}

function MysteryBody({ contents }: { contents: MysteryBoxContents }) {
  if (!contents.info.hasData) return <HiddenNote />;
  const jackpots = new Set(getJackpots(contents.entries));
  // 只有兩三樣大獎時排到最上面；一大串並列（例：七種五級秘笈）就留在原本的位置，只加標記。
  const pinned = jackpots.size <= JACKPOT_NAMED ? jackpots : new Set<MysteryEntry>();
  const ordered = [...pinned, ...contents.entries.filter((e) => !pinned.has(e))];
  const rows: MysteryTableRow[] = ordered.map((e) => {
    const n = entryName(e);
    return {
      key: String(e.seq),
      icon: n.icon,
      name: n.node,
      search: n.text,
      qty: `×${e.qty.toLocaleString("zh-TW")}`,
      prob: formatProb(e.prob),
      rare: e.prob < RARE_BELOW,
      jackpot: jackpots.has(e),
      nested: e.contents ? <NestedBox contents={e.contents} /> : null,
    };
  });
  return <MysteryTable rows={rows} />;
}

function NestedBox({ contents }: { contents: MysteryBoxContents }) {
  const drop = formatDrop(contents.info);
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-muted-foreground">
        {contents.info.boxName ?? `道具 #${contents.info.boxItemId}`} 的內容
        {drop && ` · ${drop}`}
      </p>
      <MysteryBody contents={contents} />
    </div>
  );
}

/** 2A：這個道具是隨機寶箱 → 「開啟可能獲得（隨機）」。 */
export function MysteryContentsSection({ contents }: { contents: MysteryBoxContents | null }) {
  if (!contents) return null;
  const { info } = contents;
  const jackpots = getJackpots(contents.entries);
  const drop = info.hasData ? formatDrop(info) : null;
  const highlight = [
    // 一次一樣是常態，有大獎可寫時就省略
    drop && !(jackpots.length > 0 && info.minDrop === 1 && info.maxDrop === 1) ? drop : null,
    jackpots.length > 0 ? `大獎 ${jackpotNames(jackpots)}` : null,
  ].filter((x) => x != null);
  return (
    <ItemSubSection
      title="開啟可能獲得（隨機）"
      count={info.hasData ? `${contents.entries.length} 項` : "未公開"}
      highlight={highlight.join(" · ") || null}
      note={contentsNote(info)}
    >
      <MysteryBody contents={contents} />
    </ItemSubSection>
  );
}

// =========================================================================
// 2B：可從這些寶箱開出
// =========================================================================

interface SourceGroup {
  first: MysterySource;
  seqs: MysterySource[];
  total: number;
}

function groupSources(rows: MysterySource[]): SourceGroup[] {
  const map = new Map<number, SourceGroup>();
  for (const r of rows) {
    const g = map.get(r.boxItemId);
    if (g) {
      g.seqs.push(r);
      g.total += r.prob;
    } else {
      map.set(r.boxItemId, { first: r, seqs: [r], total: r.prob });
    }
  }
  return [...map.values()].sort((a, b) => b.total - a.total || a.first.boxItemId - b.first.boxItemId);
}

function qtyRange(seqs: MysterySource[]): string {
  const qs = seqs.map((s) => s.qty);
  const min = Math.min(...qs);
  const max = Math.max(...qs);
  return min === max ? `×${min}` : `×${min}–${max}`;
}

function SourceRow({ group: { first, seqs, total } }: { group: SourceGroup }) {
  const name = first.boxName ?? `道具 #${first.boxItemId}`;
  const multi = seqs.length > 1;
  return (
    <LinkListRow href={`/items/${first.boxItemId}`}>
      <ItemIcon image={first.boxIcon} alt={name} className="size-6 self-center" />
      <span className="font-medium">{name}</span>
      {first.saleGp != null && <SaleBadge gp={first.saleGp} />}
      {first.year != null && <span className="text-xs text-muted-foreground"><span className="font-mono tabular-nums">{first.year}</span> 年</span>}
      <span className="font-mono text-xs text-muted-foreground">#{first.boxItemId}</span>
      <span className="font-mono text-xs text-muted-foreground">{qtyRange(seqs)}</span>
      <span className="ml-auto font-mono text-sm tabular-nums">
        {multi && <span className="mr-1 text-xs text-muted-foreground">合計</span>}
        {formatProb(total)}
      </span>
      {multi && (
        <span className="basis-full pl-9 font-mono text-xs leading-relaxed text-muted-foreground">
          {seqs.map((s) => `×${s.qty} ${formatProb(s.prob)}`).join(" · ")}
        </span>
      )}
    </LinkListRow>
  );
}

function SourceList({ groups }: { groups: SourceGroup[] }) {
  return (
    <ShowMoreList unit="種">
      {groups.map((g) => (
        <SourceRow key={g.first.boxItemId} group={g} />
      ))}
    </ShowMoreList>
  );
}

/** 商城現在賣的先列，其他收起來；都沒在賣時照機率列。 */
export function MysterySourcesSection({ sources }: { sources: MysterySource[] }) {
  if (sources.length === 0) return null;
  const groups = groupSources(sources);
  const onSale = groups.filter((g) => g.first.saleGp != null);
  // 沒在賣的新的排前面：越新的越可能還有人賣；查不到年份的排最後，同年照機率。
  const rest = groups
    .filter((g) => g.first.saleGp == null)
    .sort((a, b) => (b.first.year ?? 0) - (a.first.year ?? 0));
  const top = (onSale[0] ?? rest[0]).first;
  const topName = top.boxName ?? `道具 #${top.boxItemId}`;
  return (
    <ItemSubSection
      title="可從這些寶箱開出（隨機）"
      count={onSale.length > 0 ? `販售中 ${onSale.length} 種` : `${groups.length} 種`}
      highlight={onSale.length > 0 ? `${topName} ${formatProb(onSale[0].total)}` : top.year ? `${topName}（${top.year}）` : topName}
      note="機率為開啟一次時抽中此道具的機率；同一寶箱可開出不同數量時，另列各數量的機率並加總。「販售中」依客戶端的商城清單，每次改版更新；年份是官方公告第一次提到的時間，查不到的不標。沒在賣的寶箱仍可能從活動、任務或市集取得。"
    >
      <SourceList groups={onSale.length > 0 ? onSale : rest} />
      {onSale.length > 0 && rest.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="group inline-flex w-auto items-center gap-1 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
            商城沒在賣的 {rest.length} 種
            <ChevronDownIcon className="size-4 transition-transform group-data-[panel-open]:rotate-180" aria-hidden />
          </CollapsibleTrigger>
          <CollapsiblePanel hiddenUntilFound>
            <div className="pt-2">
              <SourceList groups={rest} />
            </div>
          </CollapsiblePanel>
        </Collapsible>
      )}
    </ItemSubSection>
  );
}
