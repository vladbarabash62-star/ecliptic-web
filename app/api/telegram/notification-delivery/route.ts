import { timingSafeEqual } from "node:crypto";
import { notificationButtonMarkup } from "../../../../lib/telegramNotifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = process.env.CLOUDFLARE_ANALYTICS_SECRET;
  const supplied = request.headers.get("authorization") || "";
  const expected = "Bearer " + (secret || "");
  if (!secret || Buffer.byteLength(supplied) !== Buffer.byteLength(expected) ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  if (!body || ![body.chatId, body.sourceChatId, body.messageId].every(id => Number.isSafeInteger(id) && id > 0)) {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }
  const markup = notificationButtonMarkup(body.button);
  if (body.button && !markup) return Response.json({ fatal: true, reason: "configuration" }, { status: 422 });
  const token = process.env.TELEGRAM_LOGIN_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_WEBAPP_BOT_TOKEN;
  if (!token) return Response.json({ retryAfter: 30 }, { status: 503 });
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/copyMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: body.chatId, from_chat_id: body.sourceChatId, message_id: body.messageId,
        ...(markup ? { reply_markup: markup } : {}) }),
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json() as { ok?: boolean; description?: string; parameters?: { retry_after?: number } };
    if (result.ok) return Response.json({ ok: true });
    if (response.status === 429) return Response.json({ retryAfter: result.parameters?.retry_after || 30 }, { status: 429 });
    const description = result.description || "";
    if (/message to copy not found|message can't be copied|message_id_invalid|protected content/i.test(description)) {
      return Response.json({ fatal: true, reason: "source" }, { status: 422 });
    }
    if (/blocked by the user/i.test(description)) return Response.json({ permanent: true, reason: "blocked" }, { status: 400 });
    if (/user is deactivated/i.test(description)) return Response.json({ permanent: true, reason: "deactivated" }, { status: 400 });
    if (/chat not found|can't initiate conversation/i.test(description)) {
      return Response.json({ permanent: true, reason: "not_started" }, { status: 400 });
    }
    if (response.status === 403) return Response.json({ permanent: true, reason: "forbidden" }, { status: 400 });
    if (response.status === 400 || response.status === 401) return Response.json({ fatal: true, reason: "configuration" }, { status: 422 });
  } catch {}
  return Response.json({ retryAfter: 30 }, { status: 503 });
}
