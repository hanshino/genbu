import { Badge } from "@/components/ui/badge";
import { ItemCover } from "@/components/items/item-cover";
import type { Item } from "@/lib/types/item";
import { displayableAttributeKeys, itemAttributeNames } from "@/lib/constants/i18n";
import { ITEM_TYPE_LABELS } from "@/lib/constants/item-types";
import { isUnidentifiedNote } from "@/lib/item-note";
import type { EquipmentImage } from "@/lib/equipment-images";
import type { EntityImage } from "@/lib/queries/images";

interface ItemDetailProps {
  item: Item;
  maxValues?: Record<string, number>;
  cover?: EquipmentImage | null;
  fallbackIcon?: EntityImage | null;
  /** 名稱旁的額外標籤（販售中）。 */
  titleBadge?: React.ReactNode;
  /** 名稱下面那一行（禮盒的大獎）。 */
  titleNote?: React.ReactNode;
  /** 禮盒推出的年份。 */
  releaseYear?: number | null;
  /** 賣給商店拿到的銀兩；null = 不能賣或不值錢。 */
  sellPrice?: number | null;
}

const formatSigned = (value: number) => (value > 0 ? `+${value}` : String(value));

/** 體力／真氣可能是上限的百分比：2 = 回復，3 = 提高上限。 */
function attributeRow(item: Item, key: (typeof displayableAttributeKeys)[number] | "attack_speed") {
  const value = item[key];
  const label = itemAttributeNames[key] ?? key;
  const flag = key === "hp" ? item.hp_flag : key === "mp" ? item.mp_flag : null;
  if (flag === 2) return { key, value, label: `回復${label}`, text: `${value}%` };
  if (flag === 3) return { key, value, label: `${label}上限`, text: `${formatSigned(value)}%` };
  return { key, value, label, text: formatSigned(value) };
}

export function ItemDetail({ item, maxValues, cover, fallbackIcon, titleBadge, titleNote, releaseYear, sellPrice }: ItemDetailProps) {
  // 攻速只有這頁要看，不進 displayableAttributeKeys（那份也是排行榜的權重清單）
  const attributes = [...displayableAttributeKeys, "attack_speed" as const]
    .map((key) => attributeRow(item, key))
    .filter((row) => row.value != null && row.value !== 0);

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row-reverse sm:items-start">
        {cover ? (
          <div className="shrink-0 self-center sm:self-start">
            <ItemCover cover={cover} alt={item.name} />
          </div>
        ) : fallbackIcon ? (
          <div className="shrink-0 self-center sm:self-start">
            <ItemCover
              cover={{ src: fallbackIcon.url, sourceUrl: fallbackIcon.url }}
              alt={item.name}
              pixelated
            />
          </div>
        ) : null}
        <header className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{item.name}</h1>
            {item.type && (
              <Badge variant="secondary">{ITEM_TYPE_LABELS[item.type] ?? item.type}</Badge>
            )}
            {titleBadge}
          </div>
          {titleNote}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="font-mono">#{item.id}</span>
            {releaseYear != null && <span>{releaseYear} 年推出</span>}
            <span>等級 {item.level}</span>
            <span>重量 {item.weight}</span>
            {item.value > 0 && <span>販售價 {item.value}</span>}
            {sellPrice != null && <span>賣給商店 {sellPrice.toLocaleString("zh-TW")}</span>}
            {item.durability > 0 && <span>耐久 {item.durability}</span>}
          </div>
          {item.note && (
            <p className="whitespace-pre-line text-sm text-muted-foreground">
              {isUnidentifiedNote(item.note) && "未鑑定時顯示為："}
              {item.note.replace(/\\n/g, "\n")}
            </p>
          )}
          {item.summary && (
            <p className="whitespace-pre-line text-sm leading-relaxed">
              {item.summary.replace(/[\\/]n/g, "\n")}
            </p>
          )}
        </header>
      </div>

      {attributes.length > 0 && (
        <div className="rounded-lg border border-border/60 bg-card">
          <div className="border-b border-border/60 px-4 py-2 text-sm font-medium">屬性</div>
          {maxValues ? (
            <div className="space-y-2 p-4">
              {attributes.map((row) => {
                const max = Math.max(1, maxValues[row.key] ?? 0);
                const pct = Math.max(0, Math.min(100, (row.value / max) * 100));
                return (
                  <div
                    key={row.key}
                    className="grid grid-cols-[5rem_1fr_4.5rem] items-center gap-3"
                  >
                    <span className="text-xs text-muted-foreground">{row.label}</span>
                    <div
                      className="h-1.5 overflow-hidden rounded-full bg-muted"
                      role="meter"
                      aria-label={row.label}
                      aria-valuenow={row.value}
                      aria-valuemin={0}
                      aria-valuemax={max}
                    >
                      <div
                        className="h-full bg-primary/70 transition-[width] motion-reduce:transition-none"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="font-mono text-right text-sm font-medium">{row.text}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2 p-4">
              {attributes.map((row) => (
                <div
                  key={row.key}
                  className="flex flex-col items-center rounded-md border border-border/60 bg-muted/30 px-4 py-2.5 text-center"
                >
                  <span className="font-mono text-sm font-semibold">{row.text}</span>
                  <span className="mt-0.5 text-xs text-muted-foreground">{row.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
