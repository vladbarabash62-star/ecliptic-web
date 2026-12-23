import { timingSafeEqual } from "node:crypto";
import { notificationBridge } from "../../../../lib/telegramNotifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const key = process.env.TELEGRAM_NOTIFICATION_SETUP_KEY;
  const supplied = request.headers.get("authorization") || "";
  const expected = "Bearer " + (key || "");
  if (!key || Buffer.byteLength(supplied) !== Buffer.byteLength(expected) ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const token = process.env.TELEGRAM_LOGIN_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_WEBAPP_BOT_TOKEN;
  if (!token) return Response.json({ error: "Bot token missing" }, { status: 503 });
  const body = await request.json().catch(() => null) as { action?: string } | null;
  try {
    const api = async (method: string, payload?: Record<string, unknown>) => {
      const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload || {}), signal: AbortSignal.timeout(15000),
      });
      return await response.json() as { ok?: boolean; result?: Record<string, unknown> };
    };
    const me = await api("getMe");
    const info = await api("getWebhookInfo");
    const username = String(me.result?.username || "");
    const target = (process.env.TELEGRAM_NOTIFICATION_BOT_USERNAME || "Ecliptic_Store_BOT").replace(/^@/, "");
    const matches = Boolean(me.ok && username.toLowerCase() === target.toLowerCase());
    const webhook = String(info.result?.url || "");
    if (body?.action === "verify") {
      await notificationBridge({ action: "status", managerId: 1 });
      return Response.json({ ok: true, username, matches, webhook, pending: info.result?.pending_update_count || 0,
        lastErrorDate: info.result?.last_error_date || null });
    }
    if (body?.action === "inspect") return Response.json({ ok: Boolean(me.ok && info.ok), username, matches, webhook });
    if (body?.action !== "configure" || !matches || !info.ok || !process.env.TELEGRAM_WEBHOOK_SECRET) {
      return Response.json({ error: "Configuration requirements not met", username, matches }, { status: 409 });
    }
    if (webhook && !/^https:\/\/(?:www\.)?ecliptic\.website\/api\/telegram\/webhook\/?$/.test(webhook)) {
      return Response.json({ error: "Existing webhook points elsewhere", webhook }, { status: 409 });
    }
    const result = await api("setWebhook", {
      url: "https://www.ecliptic.website/api/telegram/webhook",
      secret_token: process.env.TELEGRAM_WEBHOOK_SECRET,
      allowed_updates: ["message", "business_message", "business_connection", "callback_query"],
      drop_pending_updates: false,
    });
    return Response.json({ ok: Boolean(result.ok) }, { status: result.ok ? 200 : 502 });
  } catch {
    return Response.json({ error: "Telegram unavailable" }, { status: 502 });
  }
}
