export const NOTIFICATION_TIME_ZONE = "Europe/Chisinau";

export function isNotificationManager(from: { id?: number; username?: string } | undefined, chatId?: number) {
  if (!from?.id || from.id !== chatId || !Number.isSafeInteger(chatId) || chatId! <= 0) return false;
  const configured = process.env.TELEGRAM_NOTIFICATION_MANAGER_ID?.trim();
  return configured ? String(from.id) === configured : String(from.username || "").toLowerCase() === "ecliptic_store_pmr";
}

export function parseNotificationDate(text: string) {
  const match = text.trim().match(/^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2})[.:](\d{2})$/);
  if (!match) return null;
  const [, dd, mm, yyyy, hh, min] = match.map(Number);
  if (hh > 23 || min > 59 || yyyy < 2020 || yyyy > 2100) return null;
  const desired = Date.UTC(yyyy, mm - 1, dd, hh, min);
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: NOTIFICATION_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  function localAsUtc(time: number) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(time)).map(p => [p.type, p.value]));
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
  }
  let candidate = desired;
  for (let i = 0; i < 4; i++) candidate += desired - localAsUtc(candidate);
  return localAsUtc(candidate) === desired && new Date(desired).getUTCDate() === dd &&
    new Date(desired).getUTCMonth() === mm - 1 && candidate > Date.now() ? candidate : null;
}

export function formatNotificationDate(at: number) {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: NOTIFICATION_TIME_ZONE, dateStyle: "short", timeStyle: "short",
  }).format(new Date(at));
}

export async function notificationBridge(payload: Record<string, unknown>) {
  const url = process.env.CLOUDFLARE_ANALYTICS_URL?.replace(/\/$/, "");
  const secret = process.env.CLOUDFLARE_ANALYTICS_SECRET;
  if (!url || !secret) throw new Error("Планировщик уведомлений не подключён.");
  const response = await fetch(url + "/notifications", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
    body: JSON.stringify(payload), cache: "no-store", signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !data?.ok) throw new Error(typeof data?.error === "string" ? data.error : "Планировщик уведомлений недоступен.");
  return data;
}

export async function configureNotificationCommands(chatId: number, token: string) {
  await fetch(`https://api.telegram.org/bot${token}/setMyCommands`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      scope: { type: "chat", chat_id: chatId },
      commands: [
        { command: "kom", description: "Меню управления" },
        { command: "notifications", description: "Уведомления" },
      ],
    }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => undefined);
}

export async function isNotificationBot(token: string) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(10000) });
    const data = await response.json() as { ok?: boolean; result?: { username?: string } };
    const expected = (process.env.TELEGRAM_NOTIFICATION_BOT_USERNAME || "Ecliptic_Store_BOT").replace(/^@/, "").toLowerCase();
    return Boolean(data.ok && data.result?.username?.toLowerCase() === expected);
  } catch {
    return false;
  }
}
