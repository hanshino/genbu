import { randomUUID } from "node:crypto";

/**
 * LINE Messaging API（官方帳號推播）。和 tthol-line-bot 共用同一個官方帳號與 token，
 * 也共用每月的免費則數；沒設 token 時整個到價通知功能不出現。
 */
const API = "https://api.line.me/v2/bot";

function token(): string | undefined {
  return process.env.LINE_BOT_ACCESS_TOKEN || undefined;
}

export function messagingEnabled(): boolean {
  return token() !== undefined;
}

function call(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${API}${path}`, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token()}` },
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
}

/** 是不是收得到通知的好友。LINE 查不到（沒加或封鎖）回 false，連線失敗回 null。 */
export async function isFriend(sub: string): Promise<boolean | null> {
  try {
    const response = await call(`/profile/${encodeURIComponent(sub)}`);
    if (response.ok) return true;
    return response.status === 404 ? false : null;
  } catch {
    return null;
  }
}

/** 這個月官方帳號已用的則數（約略值，含後台手動群發）；查不到回 null。 */
export async function monthlyUsage(): Promise<number | null> {
  try {
    const response = await call("/message/quota/consumption");
    const used = response.ok ? (await response.json()).totalUsage : null;
    return Number.isInteger(used) ? used : null;
  } catch {
    return null;
  }
}

let addFriend: string | null = null;

/** 加好友連結；官方帳號的 ID 不會變，查到一次就記住。 */
export async function addFriendUrl(): Promise<string | null> {
  if (addFriend) return addFriend;
  try {
    const response = await call("/info");
    const id = response.ok ? (await response.json()).basicId : null;
    if (typeof id !== "string") return null;
    return (addFriend = `https://line.me/R/ti/p/${encodeURIComponent(id)}`);
  } catch {
    return null;
  }
}

/**
 * sent：LINE 收下了。rejected：確定沒送出，可以下次再試。quota：這個月則數用完。
 * unknown：逾時或 5xx，可能已送達，所以不能再送一次新的。
 */
export type PushResult = "sent" | "rejected" | "quota" | "unknown";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 同一個重試識別碼最多送三次，LINE 保證只會送達一次。 */
export async function pushMessage(to: string, message: object): Promise<PushResult> {
  const body = JSON.stringify({ to, messages: [message] });
  const headers = { "Content-Type": "application/json", "X-Line-Retry-Key": randomUUID() };
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await wait(500 * 2 ** attempt);
    try {
      const response = await call("/message/push", { method: "POST", headers, body });
      if (response.ok || response.status === 409) return "sent";
      if (response.status === 429) {
        const error = await response.json().catch(() => null);
        return /monthly limit/i.test(error?.message ?? "") ? "quota" : "rejected";
      }
      if (response.status < 500) {
        console.error("LINE push rejected", response.status);
        return "rejected";
      }
    } catch {
      // 逾時或斷線：用同一個識別碼重試。
    }
  }
  console.error("LINE push result unknown");
  return "unknown";
}
