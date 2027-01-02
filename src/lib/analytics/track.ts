type EventProps = Record<string, string | number | boolean>;

declare global {
  interface Window {
    umami?: {
      track: (name: string, props?: EventProps) => void;
    };
  }
}

// Umami 在 hydration 之後才載入；頁面一開就送的事件（登入成功）先存著，載入後補送。
// 腳本被擋掉時永遠不會補送，所以設上限。
const MAX_PENDING = 20;
const pending: [name: string, props?: EventProps][] = [];

export function track(name: string, props?: EventProps): void {
  if (typeof window === "undefined") return;
  if (window.umami) window.umami.track(name, props);
  else if (pending.length < MAX_PENDING) pending.push([name, props]);
}

/** Umami 腳本載入完成時呼叫。 */
export function flushPendingEvents(): void {
  for (const [name, props] of pending.splice(0)) window.umami?.track(name, props);
}
