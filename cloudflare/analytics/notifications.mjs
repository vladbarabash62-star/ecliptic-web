const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const validId = (id) => Number.isSafeInteger(id) && id > 0;
const INTERVAL = 3000;
const DELIVERY_URL = "https://www.ecliptic.website/api/telegram/notification-delivery";

async function schema(db) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS notification_subscribers (chat_id INTEGER PRIMARY KEY)"),
    db.prepare("CREATE TABLE IF NOT EXISTS notification_targets (campaign_id TEXT NOT NULL, chat_id INTEGER NOT NULL, PRIMARY KEY(campaign_id, chat_id))"),
  ]);
}

export async function notificationRequest(request, env) {
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const body = await request.json().catch(() => null);
  if (!body || !validId(body.managerId)) return reply({ error: "Invalid request" }, 400);
  await schema(env.DB);
  if (body.action === "register") {
    await env.DB.prepare("INSERT OR IGNORE INTO notification_subscribers(chat_id) VALUES (?)").bind(body.managerId).run();
    return reply({ ok: true });
  }
  const stub = env.NOTIFICATIONS.get(env.NOTIFICATIONS.idFromName("dispatcher-v1"));
  return stub.fetch("https://notifications.internal/", { method: "POST", body: JSON.stringify(body) });
}

// A single durable dispatcher serializes sends across all campaigns.
export class NotificationDispatcher {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.chain = Promise.resolve();
  }
  exclusive(fn) {
    const task = this.chain.then(fn, fn);
    this.chain = task.catch(() => {});
    return task;
  }
  async fetch(request) {
    return this.exclusive(async () => {
      const input = await request.json();
      const key = "draft:" + input.managerId;
      if (input.action === "start") {
        await this.ctx.storage.put(key, { step: "content" });
        return reply({ ok: true, step: "content" });
      }
      if (input.action === "cancel") {
        await this.ctx.storage.delete(key);
        return reply({ ok: true });
      }
      if (input.action === "status") {
        const active = await this.ctx.storage.get("campaign");
        return reply({ ok: true, campaign: active ? { sent: active.sent, failed: active.failed, total: active.total, at: active.at, state: active.state } : null });
      }
      if (input.action === "stop") {
        const active = await this.ctx.storage.get("campaign");
        if (active) {
          active.state = "stopped";
          await this.ctx.storage.put("campaign", active);
          await this.ctx.storage.deleteAlarm();
        }
        return reply({ ok: true });
      }
      const draft = await this.ctx.storage.get(key);
      if (input.action === "input") {
        if (!draft) return reply({ ok: true, step: "inactive" });
        if (draft.step === "content" && validId(input.messageId)) {
          await this.ctx.storage.put(key, { step: "date", messageId: input.messageId });
          return reply({ ok: true, step: "date" });
        }
        if (draft.step === "date") {
          if (!Number.isSafeInteger(input.at) || input.at <= Date.now()) return reply({ ok: true, step: "invalid_date" });
          await this.ctx.storage.put(key, { ...draft, step: "confirm", at: input.at });
          return reply({ ok: true, step: "confirm", at: input.at });
        }
        return reply({ ok: true, step: "await_confirm" });
      }
      if (!draft) return reply({ error: "Сначала откройте уведомления." }, 400);
      if (input.action === "content" && draft.step === "content" && validId(input.messageId)) {
        await this.ctx.storage.put(key, { step: "date", messageId: input.messageId });
        return reply({ ok: true, step: "date" });
      }
      if (input.action === "date" && draft.step === "date" && Number.isSafeInteger(input.at) && input.at > Date.now()) {
        await this.ctx.storage.put(key, { ...draft, step: "confirm", at: input.at });
        return reply({ ok: true, step: "confirm" });
      }
      if (input.action === "confirm" && draft.step === "confirm" && draft.at > Date.now()) {
        const previous = await this.ctx.storage.get("campaign");
        if (previous && ["scheduled", "running"].includes(previous.state)) return reply({ error: "Уже есть активная рассылка. Остановите её перед новой." }, 409);
        const id = crypto.randomUUID();
        // Recover historical private chats recorded by the bot. Telegram rejects
        // delivery to chats that have not started this bot or have blocked it.
        const history = await this.env.DB.prepare("SELECT data FROM state WHERE key = ?").bind("telegram-chat-history-v1").first();
        const customers = await this.env.DB.prepare("SELECT data FROM state WHERE key = ?").bind("customer-store-v1").first();
        let oldIds = [];
        try { oldIds = Object.keys(JSON.parse(history?.data || "{}")).map(Number).filter(validId); } catch {}
        try {
          const users = Object.values(JSON.parse(customers?.data || "{}").users || {});
          oldIds.push(...users.filter(user => user?.provider === "telegram").map(user => Number(user.providerId)).filter(validId));
        } catch {}
        oldIds = [...new Set(oldIds)];
        for (let i = 0; i < oldIds.length; i += 80) {
          await this.env.DB.batch(oldIds.slice(i, i + 80).map(chatId =>
            this.env.DB.prepare("INSERT OR IGNORE INTO notification_subscribers(chat_id) VALUES (?)").bind(chatId)));
        }
        await this.env.DB.prepare("INSERT INTO notification_targets(campaign_id, chat_id) SELECT ?, chat_id FROM notification_subscribers WHERE chat_id != ?").bind(id, input.managerId).run();
        const count = await this.env.DB.prepare("SELECT COUNT(*) AS n FROM notification_targets WHERE campaign_id = ?").bind(id).first();
        const campaign = { id, managerId: input.managerId, messageId: draft.messageId, at: draft.at, state: "scheduled", sent: 0, failed: 0, total: Number(count?.n || 0), cursor: 0 };
        await this.ctx.storage.put("campaign", campaign);
        await this.ctx.storage.setAlarm(draft.at);
        await this.ctx.storage.delete(key);
        return reply({ ok: true, total: campaign.total });
      }
      return reply({ error: "Шаг устарел. Начните заново." }, 400);
    });
  }
  async alarm() {
    return this.exclusive(async () => {
      const campaign = await this.ctx.storage.get("campaign");
      if (!campaign || !["scheduled", "running"].includes(campaign.state)) return;
      if (Date.now() < campaign.at) { await this.ctx.storage.setAlarm(campaign.at); return; }
      const target = await this.env.DB.prepare("SELECT chat_id FROM notification_targets WHERE campaign_id = ? AND chat_id > ? ORDER BY chat_id LIMIT 1").bind(campaign.id, campaign.cursor).first();
      if (!target) {
        campaign.state = "done";
        await this.ctx.storage.put("campaign", campaign);
        await this.env.DB.prepare("DELETE FROM notification_targets WHERE campaign_id = ?").bind(campaign.id).run();
        return;
      }
      campaign.state = "running";
      let result;
      try {
        // The site owns the bot token. Never expose it to the browser or store it here.
        const response = await fetch(DELIVERY_URL, {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + this.env.ANALYTICS_BRIDGE_SECRET },
          body: JSON.stringify({ chatId: target.chat_id, sourceChatId: campaign.managerId, messageId: campaign.messageId }),
          signal: AbortSignal.timeout(20000),
        });
        result = await response.json().catch(() => null);
        if (!response.ok && !result?.permanent && !result?.fatal) result = { retryAfter: 30 };
      } catch { result = { retryAfter: 30 }; }
      if (result?.fatal) {
        campaign.state = "source_unavailable";
        await this.ctx.storage.put("campaign", campaign);
        return;
      }
      if (result?.retryAfter) {
        await this.ctx.storage.put("campaign", campaign);
        await this.ctx.storage.setAlarm(Date.now() + Math.max(3, Number(result.retryAfter) || 30) * 1000);
        return;
      }
      if (result?.ok) campaign.sent++;
      else campaign.failed++;
      campaign.cursor = target.chat_id;
      await this.ctx.storage.put("campaign", campaign);
      await this.ctx.storage.setAlarm(Date.now() + INTERVAL);
    });
  }
}
