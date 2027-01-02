"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PencilIcon, Trash2Icon } from "lucide-react";
import { ItemIcon } from "@/components/common/item-icon";
import {
  AddFriendNote,
  ModifiedCheckbox,
  PRICE_ERROR,
  PriceInput,
  QuotaNote,
} from "@/components/market/price-alert-parts";
import { alertApi, useAddFriend } from "@/components/market/use-alert-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { track } from "@/lib/analytics/track";
import { MAX_ALERTS, parseWan, wan } from "@/lib/price-alert";
import type { EntityImage } from "@/lib/queries/images";
import type { AlertStatus } from "@/lib/queries/price-alerts";

export type AlertRow = AlertStatus & {
  name: string;
  icon: EntityImage | null;
  equipment: boolean;
  serverName: string;
  /** 上次推播的時間；伺服器先排好字，瀏覽器的格式可能不同 */
  notifiedText: string | null;
};

const keyOf = (row: AlertRow) => `${row.server}-${row.itemId}`;

function AlertItem({ row, onError }: { row: AlertRow; onError: (message: string) => void }) {
  const router = useRouter();
  const [mode, setMode] = useState<"view" | "edit" | "deleted">("view");
  const [text, setText] = useState("");
  const [includeModified, setIncludeModified] = useState(row.includeModified);
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  // 換模式後原本的按鈕會消失，焦點交給接手的元件；第一次渲染不搶焦點。
  const shown = useRef(mode);
  useEffect(() => {
    if (shown.current === mode) return;
    shown.current = mode;
    ({ view: editButton, edit: input, deleted: undoButton })[mode].current?.focus();
  }, [mode]);

  const target = { server: row.server, itemId: row.itemId };

  async function run(next: "view" | "deleted", action: () => Promise<unknown>) {
    setBusy(true);
    onError("");
    try {
      await action();
      setMode(next);
      // 刪除後先不重抓，這一列要留著讓玩家復原。
      if (next === "view") router.refresh();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (mode === "deleted") {
    return (
      <li
        className="flex min-h-16 items-center gap-2 py-2 text-sm text-muted-foreground"
        role="status"
      >
        <span className="min-w-0 flex-1">已刪除「{row.name}」的通知</span>
        <Button
          ref={undoButton}
          variant="ghost"
          disabled={busy}
          className="h-11 text-foreground sm:h-9"
          onClick={() =>
            void run("view", () =>
              alertApi("PUT", {
                ...target,
                price: row.price,
                includeModified: row.includeModified,
              }),
            )
          }
        >
          復原
        </Button>
      </li>
    );
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const price = parseWan(text);
    if (price == null) {
      setInvalid(true);
      input.current?.focus();
      return;
    }
    void run("view", async () => {
      await alertApi("PUT", { ...target, price, includeModified });
      track("price_alert_save", { source: "list" });
    });
  }

  return (
    <li className="flex items-start gap-3 py-3">
      <ItemIcon image={row.icon} alt="" className="mt-0.5 size-10" pixelated />
      <div className="min-w-0 flex-1">
        <Link
          href={`/items/${row.itemId}?server=${row.server}#market-listings`}
          className="rounded-sm font-medium hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {row.name}
        </Link>
        {mode === "edit" ? (
          <form noValidate onSubmit={submit} className="mt-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <PriceInput
                ref={input}
                unit="萬以下"
                className="w-32"
                aria-label={`${row.name}的單價`}
                aria-invalid={invalid || undefined}
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  setInvalid(false);
                }}
              />
              <Button type="submit" disabled={busy} className="h-11 sm:h-9">
                {busy ? "儲存中…" : "儲存"}
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                className="h-11 sm:h-9"
                onClick={() => setMode("view")}
              >
                取消
              </Button>
            </div>
            {invalid && (
              <p role="alert" className="mt-1.5 text-xs text-destructive">
                {PRICE_ERROR}
              </p>
            )}
            {row.equipment && (
              <ModifiedCheckbox checked={includeModified} onCheckedChange={setIncludeModified} />
            )}
          </form>
        ) : (
          <div className="mt-0.5 space-y-0.5 text-xs text-muted-foreground tabular-nums">
            <p>
              {row.serverName}，{wan(row.price)} 萬以下
              {row.equipment && row.includeModified && "，包含已強化"}
            </p>
            {row.stalls > 0 ? (
              <p className="font-medium text-celadon-ink">現在有 {row.stalls} 攤符合</p>
            ) : (
              <p>{row.low == null ? "目前沒人賣" : `目前最低 ${wan(row.low)} 萬`}</p>
            )}
            {row.notifiedText && <p>{row.notifiedText} 通知過</p>}
          </div>
        )}
      </div>
      {mode === "view" && (
        <div className="flex shrink-0">
          <Button
            ref={editButton}
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label={`修改${row.name}的通知`}
            onClick={() => {
              setText(wan(row.price));
              setIncludeModified(row.includeModified);
              setInvalid(false);
              setMode("edit");
            }}
          >
            <PencilIcon aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-11"
            disabled={busy}
            aria-label={`刪除${row.name}的通知`}
            onClick={() =>
              void run("deleted", async () => {
                await alertApi("DELETE", target);
                track("price_alert_delete", { source: "list" });
              })
            }
          >
            <Trash2Icon aria-hidden />
          </Button>
        </div>
      )}
    </li>
  );
}

export function AlertList({
  rows,
  paused,
  quotaUp,
}: {
  rows: AlertRow[];
  paused: boolean;
  quotaUp: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const addUrl = useAddFriend(rows.length > 0);

  async function togglePause() {
    setBusy(true);
    setError("");
    try {
      await alertApi("PATCH", { paused: !paused });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-bold sm:text-3xl">到價通知</h1>
          <p className="mt-1.5 flex items-center gap-2 text-sm text-muted-foreground tabular-nums">
            {rows.length} / {MAX_ALERTS} 件{paused && <Badge variant="secondary">已暫停</Badge>}
          </p>
        </div>
        {rows.length > 0 && (
          <Button
            variant="outline"
            disabled={busy}
            className="h-11 sm:h-9"
            onClick={() => void togglePause()}
          >
            {paused ? "恢復通知" : "暫停全部"}
          </Button>
        )}
      </header>

      <div className="mt-5 space-y-3">
        {addUrl && <AddFriendNote url={addUrl} />}
        {quotaUp && rows.length > 0 && <QuotaNote>這段期間請到這裡看符合的攤位。</QuotaNote>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {rows.length === 0 ? (
          <p className="rounded-xl border border-border/60 bg-card p-5 text-sm text-muted-foreground">
            還沒有設定。到道具頁的「市集掛單」按「到價通知」就能加入。
          </p>
        ) : (
          <ul className="divide-y divide-border/60 rounded-xl border border-border/60 bg-card px-4">
            {rows.map((row) => (
              <AlertItem key={keyOf(row)} row={row} onError={setError} />
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
