"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BellIcon, BellRingIcon } from "lucide-react";
import { LineIcon } from "@/components/auth/line-icon";
import { loginHref } from "@/components/auth/account";
import {
  AddFriendNote,
  LINE_BUTTON,
  ModifiedCheckbox,
  PRICE_ERROR,
  PriceInput,
  QuotaNote,
} from "@/components/market/price-alert-parts";
import { alertApi, useAddFriend } from "@/components/market/use-alert-api";
import { Button } from "@/components/ui/button";
import { track } from "@/lib/analytics/track";
import {
  MAX_ALERTS,
  matchesRule,
  parseWan,
  wan,
  type AlertContext,
  type AlertRule,
} from "@/lib/price-alert";
import type { ServerId } from "@/lib/queries/market-prices";

export type AlertOffer = { owner: string; price: number; modified: boolean };

// 沒登入的玩家先填價格再登入；回到這頁時用它接著存。
const PENDING_KEY = "genbu.pendingAlert";
const PENDING_MS = 10 * 60_000;

type Pending = AlertRule & { server: ServerId; itemId: number; at: number };

function putPending(value: Omit<Pending, "at">): void {
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify({ ...value, at: Date.now() }));
  } catch {
    // 存不了就只是登入後要重填一次。
  }
}

function takePending(server: ServerId, itemId: number): AlertRule | null {
  try {
    const raw = window.localStorage.getItem(PENDING_KEY);
    const value = raw ? (JSON.parse(raw) as Pending) : null;
    if (!value || value.itemId !== itemId || value.server !== server) return null;
    window.localStorage.removeItem(PENDING_KEY);
    return Date.now() - value.at < PENDING_MS ? value : null;
  } catch {
    return null;
  }
}

function hintText(offers: readonly AlertOffer[], equipment: boolean, rule: AlertRule | null) {
  const clean = offers.filter((o) => !o.modified);
  const low = (equipment ? clean : offers).reduce<number | null>(
    (min, o) => (min == null || o.price < min ? o.price : min),
    null,
  );
  const lowName = equipment ? "沒強化的最低" : "目前最低";
  if (rule) {
    const stalls = new Set(offers.filter((o) => matchesRule(rule, o)).map((o) => o.owner)).size;
    if (stalls > 0) {
      return (
        <>
          <b className="font-medium text-foreground">現在就有 {stalls} 攤符合</b>
          ，列在下面。之後有新的才會通知。
        </>
      );
    }
  }
  if (low == null)
    return offers.length ? "目前沒有未強化的在賣。" : "目前沒人賣，有人上架就會比對。";
  return rule ? `${lowName} ${wan(low)} 萬，還沒到你設的價。` : `${lowName} ${wan(low)} 萬。`;
}

/** 道具頁「市集掛單」標題列的到價通知：按鈕或已設定的價格，加上展開的表單。 */
export function PriceAlert({
  server,
  itemId,
  equipment,
  offers,
  context,
}: {
  server: ServerId;
  itemId: number;
  equipment: boolean;
  offers: readonly AlertOffer[];
  context: AlertContext;
}) {
  const router = useRouter();
  const id = useId();
  const [saved, setSaved] = useState<AlertRule | null>(context.alerts[server] ?? null);
  const [deleted, setDeleted] = useState<AlertRule | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [includeModified, setIncludeModified] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [justSaved, setJustSaved] = useState(false);
  const addUrl = useAddFriend(justSaved && saved != null);

  const input = useRef<HTMLInputElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  // 存檔、取消、刪除後原本的按鈕會消失，把焦點移到接手的那一顆。
  const focusNext = useRef<"input" | "trigger" | "undo" | null>(null);
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    const element = {
      input: input.current,
      trigger: editButton.current ?? openButton.current,
      undo: undoButton.current,
    }[target];
    element?.focus();
  });

  const full = context.full && !saved;
  const price = parseWan(text);
  const showInvalid = invalid || (text.trim() !== "" && price == null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
      // 「到價通知」頁與件數上限由伺服器算，要重抓。
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const save = (rule: AlertRule, source: string) =>
    run(async () => {
      const { alert } = await alertApi<{ alert: AlertRule }>("PUT", {
        server,
        itemId,
        price: rule.price,
        includeModified: rule.includeModified,
      });
      setSaved(alert);
      setDeleted(null);
      setOpen(false);
      setJustSaved(true);
      focusNext.current = "trigger";
      track("price_alert_save", { source });
    });

  const remove = () =>
    run(async () => {
      await alertApi("DELETE", { server, itemId });
      setDeleted(saved);
      setSaved(null);
      setOpen(false);
      focusNext.current = "undo";
      track("price_alert_delete", { source: "item" });
    });

  // 登入回來接著存。只在掛上時跑一次。
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !context.loggedIn) return;
    resumed.current = true;
    const pending = takePending(server, itemId);
    if (!pending) return;
    queueMicrotask(() => {
      setText(wan(pending.price));
      setIncludeModified(pending.includeModified);
      setOpen(true);
      void save(pending, "login");
    });
  });

  function show(rule: AlertRule | null) {
    setText(rule ? wan(rule.price) : "");
    setIncludeModified(rule?.includeModified ?? false);
    setInvalid(false);
    setError("");
    setDeleted(null);
    setOpen(true);
    focusNext.current = "input";
  }

  function close() {
    setOpen(false);
    setError("");
    focusNext.current = "trigger";
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (price == null) {
      setInvalid(true);
      input.current?.focus();
      return;
    }
    const rule = { price, includeModified: equipment ? includeModified : true };
    if (context.loggedIn) {
      void save(rule, "item");
      return;
    }
    putPending({ ...rule, server, itemId });
    track("login_start", { source: "price_alert" });
    window.location.assign(loginHref(`/items/${itemId}?server=${server}#market-listings`));
  }

  return (
    <>
      {saved && !open ? (
        <span className="inline-flex items-center gap-1.5 text-sm">
          <BellRingIcon className="size-4 text-chart-2" aria-hidden />
          <span className="tabular-nums">{wan(saved.price)} 萬以下通知</span>
          <Button
            ref={editButton}
            variant="ghost"
            className="h-11 sm:h-8"
            onClick={() => show(saved)}
          >
            修改
          </Button>
        </span>
      ) : (
        !saved && (
          <Button
            ref={openButton}
            variant="outline"
            className="h-11 sm:h-8"
            aria-expanded={open}
            aria-controls={`${id}-form`}
            onClick={() => {
              if (open) return close();
              track("price_alert_open");
              show(null);
            }}
          >
            <BellIcon aria-hidden />
            到價通知
          </Button>
        )
      )}

      {open && (
        <form
          id={`${id}-form`}
          noValidate
          onSubmit={submit}
          className="order-last basis-full space-y-3 rounded-lg border border-border/60 bg-card p-4"
        >
          {full ? (
            <p className="text-sm">
              已經設了 {MAX_ALERTS} 件。到
              <Link href="/alerts" className="mx-0.5 underline underline-offset-3">
                到價通知
              </Link>
              刪掉一件，才能再加。
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 text-sm">
                <label htmlFor={`${id}-price`}>單價</label>
                <PriceInput
                  ref={input}
                  id={`${id}-price`}
                  unit="萬銀兩"
                  value={text}
                  aria-invalid={showInvalid || undefined}
                  aria-describedby={`${id}-hint`}
                  onChange={(event) => {
                    setText(event.target.value);
                    setInvalid(false);
                  }}
                />
                <span>以下，用 LINE 通知我</span>
              </div>
              <p
                id={`${id}-hint`}
                aria-live="polite"
                className={
                  showInvalid ? "text-xs text-destructive" : "text-xs text-muted-foreground"
                }
              >
                {showInvalid
                  ? PRICE_ERROR
                  : hintText(
                      offers,
                      equipment,
                      price == null
                        ? null
                        : { price, includeModified: equipment ? includeModified : true },
                    )}
              </p>
              {equipment && (
                <ModifiedCheckbox checked={includeModified} onCheckedChange={setIncludeModified} />
              )}
            </>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {!full &&
              (context.loggedIn ? (
                <Button type="submit" disabled={busy} className="h-11 px-4 max-sm:flex-1 sm:h-9">
                  {busy ? "儲存中…" : saved ? "儲存" : "設定通知"}
                </Button>
              ) : (
                <button type="submit" className={`${LINE_BUTTON} max-sm:w-full`}>
                  <LineIcon className="size-5" />用 LINE 登入並設定
                </button>
              ))}
            <Button
              variant="ghost"
              disabled={busy}
              className="h-11 px-4 max-sm:flex-1 sm:h-9"
              onClick={close}
            >
              取消
            </Button>
            {saved && (
              <Button
                variant="ghost"
                disabled={busy}
                className="h-11 px-4 text-muted-foreground max-sm:flex-1 sm:h-9"
                onClick={() => void remove()}
              >
                刪除通知
              </Button>
            )}
          </div>
        </form>
      )}

      {deleted && !open && (
        <div
          role="status"
          className="order-last flex basis-full flex-wrap items-center gap-x-2 rounded-lg border border-dashed border-border bg-muted px-3 py-1 text-sm text-muted-foreground"
        >
          已刪除通知
          <Button
            ref={undoButton}
            variant="ghost"
            disabled={busy}
            className="h-11 text-foreground sm:h-8"
            onClick={() => void save(deleted, "undo")}
          >
            復原
          </Button>
          {error && <span className="text-destructive">{error}</span>}
        </div>
      )}

      {addUrl && !open && (
        <div className="order-last basis-full">
          <AddFriendNote url={addUrl} />
        </div>
      )}
      {context.quotaUp && (saved || open) && (
        <div className="order-last basis-full">
          <QuotaNote>
            符合的攤位仍會列在
            <Link href="/alerts" className="ml-0.5 underline underline-offset-3">
              到價通知
            </Link>
            。
          </QuotaNote>
        </div>
      )}
    </>
  );
}
