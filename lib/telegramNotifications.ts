export const NOTIFICATION_TIME_ZONE = "Europe/Chisinau";

export function notificationButtonMarkup(button: unknown) {
  if (!button || typeof button !== "object") return undefined;
  const { text, url } = button as { text?: unknown; url?: unknown };
  if (typeof text !== "string" || !text.trim() || text.length > 64 || typeof url !== "string" || url.length > 2048) return undefined;
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) return undefined;
    return { inline_keyboard: [[{ text: text.trim(), url }]] };
  } catch {
    return undefined;
  }
}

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

export function formatNotificationInputDate(at: number) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: NOTIFICATION_TIME_ZONE, day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(at)).map(part => [part.type, part.value]));
  return `${parts.day}.${parts.month}.${parts.year} ${parts.hour}:${parts.minute}`;
}

export function formatNotificationStatus(value: unknown) {
  if (!value || typeof value !== "object") return "Рассылок пока нет.";
  const c = value as {
    state: string; at: number; sent: number; failed: number; total: number;
    errors?: Record<string, number>; lastAttemptAt?: number | null; nextAttemptAt?: number | null; finishedAt?: number | null;
  };
  const states: Record<string, string> = {
    scheduled: "Запланирована", running: "Отправляется", done: "Завершена", stopped: "Остановлена",
    source_unavailable: "Остановлена — исходное сообщение недоступно",
    configuration_error: "Остановлена — ошибка настройки Telegram",
  };
  const reasons: Record<string, string> = {
    blocked: "Бот заблокирован", deactivated: "Аккаунт удалён", not_started: "Чат недоступен или бот не запущен",
    forbidden: "Telegram запретил отправку", unknown: "Другая ошибка",
  };
  const errors = c.errors || {};
  const recorded = Object.values(errors).reduce((sum, count) => sum + count, 0);
  const lines = [
    `Статус: ${states[c.state] || "Неизвестен"}`,
    `Дата запуска: ${formatNotificationDate(c.at)}`,
    `Отправлено: ${c.sent} из ${c.total}`,
    `Ошибок: ${c.failed}`,
    `Осталось: ${Math.max(0, c.total - c.sent - c.failed)}`,
  ];
  for (const [key, label] of Object.entries(reasons)) if (errors[key]) lines.push(`• ${label} — ${errors[key]}`);
  if (c.failed > recorded) lines.push(`• Без сохранённой причины — ${c.failed - recorded}`);
  if (c.finishedAt) lines.push(`Завершение: ${formatNotificationDate(c.finishedAt)}`);
  return lines.join("\n");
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
        { command: "notifications", description: "Создать рассылку" },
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
