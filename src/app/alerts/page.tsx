import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AlertList, type AlertRow } from "@/components/market/alert-list";
import { getCurrentUser } from "@/lib/auth/session";
import { messagingEnabled } from "@/lib/line/messaging";
import { isEquipmentType } from "@/lib/market-listings";
import { SERVERS } from "@/lib/market-price";
import { getMarketItemInfo } from "@/lib/queries/market-listings";
import { getAlertStatuses, isPaused, isQuotaUp } from "@/lib/queries/price-alerts";

export const metadata: Metadata = {
  title: "到價通知 | 玄武",
  robots: { index: false, follow: false },
};

const TIME = new Intl.DateTimeFormat("zh-TW", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Taipei",
});

function load(sub: string) {
  try {
    const alerts = getAlertStatuses(sub);
    const items = getMarketItemInfo(alerts.map((a) => a.itemId));
    const rows = alerts.map((a): AlertRow => {
      const item = items.get(a.itemId);
      return {
        ...a,
        name: item?.name ?? `道具 ${a.itemId}`,
        icon: item?.icon ?? null,
        equipment: isEquipmentType(item?.type ?? null),
        serverName: SERVERS.find((s) => s.id === a.server)?.name ?? a.server,
        notifiedText: a.notifiedAt == null ? null : TIME.format(a.notifiedAt * 1000),
      };
    });
    return { rows, paused: isPaused(sub), quotaUp: isQuotaUp() };
  } catch (error) {
    console.error("price alerts read failed", error);
    return null;
  }
}

export default async function AlertsPage() {
  if (!messagingEnabled()) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login?returnTo=%2Falerts");
  const data = load(user.sub);

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
      {data ? (
        <AlertList {...data} />
      ) : (
        <>
          <h1 className="font-heading text-2xl font-bold sm:text-3xl">到價通知</h1>
          <p className="mt-4 text-sm">
            讀不到你的通知。
            {/* 整頁重新載入，讓伺服器重讀一次。 */}
            <a href="/alerts" className="ml-2 underline underline-offset-3">
              重新載入
            </a>
          </p>
        </>
      )}
    </div>
  );
}
