const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const validId = (id) => Number.isSafeInteger(id) && id > 0;
const INTERVAL = 3000;
const DELIVERY_URL = "https://www.ecliptic.website/api/telegram/notification-delivery";
const validUrl = (value) => {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
};
const summary = (c) => c ? {
  sent: c.sent, failed: c.failed, total: c.total, at: c.at, state: c.state,
  errors: c.errors || {}, lastAttemptAt: c.lastAttemptAt || null,
  nextAttemptAt: c.nextAttemptAt || null, finishedAt: c.finishedAt || null,
} : null;

async function schema(db) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS notification_subscribers (chat_id INTEGER PRIMARY KEY)"),
    db.prepare("CREATE TABLE IF NOT EXISTS notification_targets (campaign_id TEXT NOT NULL, chat_id INTEGER NOT NULL, PRIMARY KEY(campaign_id, chat_id))"),
    db.prepare("CREATE TABLE IF NOT EXISTS notification_deliveries (campaign_id TEXT NOT NULL, chat_id INTEGER NOT NULL, delivered_at INTEGER NOT NULL, PRIMARY KEY(campaign_id, chat_id))"),
    db.prepare("CREATE TABLE IF NOT EXISTS notification_delivery_failures (chat_id INTEGER PRIMARY KEY, reason TEXT NOT NULL, updated_at INTEGER NOT NULL)"),
  ]);
}

export async function notificationRequest(request, env) {
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const body = await request.json().catch(() => null);
  if (!body || !validId(body.managerId)) return reply({ error: "Invalid request" }, 400);
  await schema(env.DB);
  if (body.action === "register") {
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO notification_subscribers(chat_id) VALUES (?)").bind(body.managerId),
      env.DB.prepare("DELETE FROM notification_delivery_failures WHERE chat_id = ?").bind(body.managerId),
    ]);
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
      if (input.action === "edit") {
        const active = await this.ctx.storage.get("campaign");
        if (!active || !["scheduled", "running"].includes(active.state)) return reply({ error: "Нет запланированной или выполняющейся рассылки для изменения." }, 409);
        await this.ctx.storage.put(key, { step: "edit_content", campaignId: active.id, button: active.button || null });
        return reply({ ok: true, step: "edit_content" });
      }
      if (input.action === "cancel") {
        const draft = await this.ctx.storage.get(key);
        await this.ctx.storage.delete(key);
        return reply({ ok: true, editing: Boolean(draft?.campaignId) });
      }
      if (input.action === "status") {
        const active = await this.ctx.storage.get("campaign");
        return reply({ ok: true, campaign: summary(active) });
      }
      if (input.action === "recipients") {
        const active = await this.ctx.storage.get("campaign");
        if (!active) return reply({ ok: true, campaign: null, recipients: [], offset: 0, totalRecipients: 0 });
        if (active.sent > 0 && active.cursor > 0) {
          // Preserve recipients sent before this feature was deployed for an in-flight campaign.
          await this.env.DB.prepare(`INSERT OR IGNORE INTO notification_deliveries(campaign_id, chat_id, delivered_at)
            SELECT ?, targets.chat_id, ? FROM notification_targets targets
            WHERE targets.campaign_id = ? AND targets.chat_id <= ?
            AND NOT EXISTS (SELECT 1 FROM notification_delivery_failures failures
              WHERE failures.chat_id = targets.chat_id AND failures.updated_at >= ?)`)
            .bind(active.id, active.lastAttemptAt || Date.now(), active.id, active.cursor, active.at).run();
        }
        const total = Number((await this.env.DB.prepare("SELECT COUNT(*) AS n FROM notification_deliveries WHERE campaign_id = ?").bind(active.id).first())?.n || 0);
        const limit = 20;
        const requestedOffset = Number.isSafeInteger(input.offset) && input.offset >= 0 ? input.offset : 0;
        const offset = total ? Math.min(Math.floor(requestedOffset / limit) * limit, Math.floor((total - 1) / limit) * limit) : 0;
        const rows = await this.env.DB.prepare("SELECT chat_id FROM notification_deliveries WHERE campaign_id = ? ORDER BY delivered_at, chat_id LIMIT ? OFFSET ?")
          .bind(active.id, limit, offset).all();
        return reply({ ok: true, campaign: summary(active), recipients: (rows.results || []).map(row => Number(row.chat_id)), offset, totalRecipients: total, limit });
      }
      if (input.action === "stop") {
        const active = await this.ctx.storage.get("campaign");
        if (active) {
          active.state = "stopped";
          active.finishedAt = Date.now();
          active.nextAttemptAt = null;
          await this.ctx.storage.put("campaign", active);
          await this.ctx.storage.deleteAlarm();
        }
        return reply({ ok: true });
      }
      const draft = await this.ctx.storage.get(key);
      if (input.action === "input") {
        if (!draft) return reply({ ok: true, step: "inactive" });
        if (draft.step === "content" && validId(input.messageId)) {
          await this.ctx.storage.put(key, { step: "options", messageId: input.messageId });
          return reply({ ok: true, step: "options" });
        }
        if (draft.step === "edit_content" && validId(input.messageId)) {
          await this.ctx.storage.put(key, { ...draft, step: "edit_options", messageId: input.messageId });
          return reply({ ok: true, step: "edit_options" });
        }
        if (draft.step === "label") {
          const label = typeof input.text === "string" ? input.text.trim() : "";
          if (!label || label.length > 64) return reply({ ok: true, step: "invalid_label" });
          await this.ctx.storage.put(key, { ...draft, step: "url", label });
          return reply({ ok: true, step: "url" });
        }
        if (draft.step === "url") {
          const url = typeof input.text === "string" ? input.text.trim() : "";
          if (!validUrl(url)) return reply({ ok: true, step: "invalid_url" });
          await this.ctx.storage.put(key, { ...draft, step: "preview", button: { text: draft.label, url } });
          return reply({ ok: true, step: "preview" });
        }
        if (draft.step === "date") {
          if (!Number.isSafeInteger(input.at) || input.at <= Date.now()) return reply({ ok: true, step: "invalid_date" });
          await this.ctx.storage.put(key, { ...draft, step: "confirm", at: input.at });
          return reply({ ok: true, step: "confirm", at: input.at });
        }
        return reply({ ok: true, step: "await_confirm" });
      }
      if (!draft) return reply({ error: "Сначала откройте уведомления." }, 400);
      if (input.action === "button" && ["options", "date", "confirm", "preview", "edit_options"].includes(draft.step)) {
        await this.ctx.storage.put(key, { ...draft, step: "label" });
        return reply({ ok: true, step: "label" });
      }
      if (input.action === "skip" && ["options", "label", "url", "preview", "date", "confirm"].includes(draft.step)) {
        await this.ctx.storage.put(key, { ...draft, step: "preview", button: null });
        return reply({ ok: true, step: "preview" });
      }
      if (input.action === "edit-no-button" && draft.step === "edit_options") {
        await this.ctx.storage.put(key, { ...draft, step: "preview", button: null });
        return reply({ ok: true, step: "preview" });
      }
      if (input.action === "edit-keep-button" && draft.step === "edit_options") {
        await this.ctx.storage.put(key, { ...draft, step: "preview" });
        return reply({ ok: true, step: "preview" });
      }
      if (input.action === "get_preview" && draft.step === "preview") {
        return reply({ ok: true, messageId: draft.messageId, button: draft.button || null });
      }
      if (input.action === "previewed" && draft.step === "preview") {
        const step = draft.campaignId ? "edit_confirm" : "date";
        await this.ctx.storage.put(key, { ...draft, step });
        return reply({ ok: true, step, editing: Boolean(draft.campaignId) });
      }
      if (input.action === "edit-apply" && draft.step === "edit_confirm" && draft.campaignId) {
        const active = await this.ctx.storage.get("campaign");
        if (!active || active.id !== draft.campaignId || !["scheduled", "running"].includes(active.state)) {
          return reply({ error: "Рассылка уже завершена или остановлена. Изменения не применены." }, 409);
        }
        active.messageId = draft.messageId;
        active.button = draft.button || null;
        active.contentEditedAt = Date.now();
        await this.ctx.storage.put("campaign", active);
        await this.ctx.storage.delete(key);
        return reply({ ok: true, state: active.state, sent: active.sent, total: active.total });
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
        await this.env.DB.prepare("INSERT INTO notification_targets(campaign_id, chat_id) SELECT ?, s.chat_id FROM notification_subscribers s WHERE s.chat_id != ? AND NOT EXISTS (SELECT 1 FROM notification_delivery_failures f WHERE f.chat_id = s.chat_id)").bind(id, input.managerId).run();
        const count = await this.env.DB.prepare("SELECT COUNT(*) AS n FROM notification_targets WHERE campaign_id = ?").bind(id).first();
        const campaign = { id, managerId: input.managerId, messageId: draft.messageId, button: draft.button || null,
          at: draft.at, state: "scheduled", sent: 0, failed: 0, errors: {}, total: Number(count?.n || 0), cursor: 0,
          nextAttemptAt: draft.at };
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
      if (!await this.ctx.storage.get("notification-deliveries-schema-v1")) {
        await this.env.DB.prepare("CREATE TABLE IF NOT EXISTS notification_deliveries (campaign_id TEXT NOT NULL, chat_id INTEGER NOT NULL, delivered_at INTEGER NOT NULL, PRIMARY KEY(campaign_id, chat_id))").run();
        await this.ctx.storage.put("notification-deliveries-schema-v1", true);
      }
      const backfillKey = `notification-deliveries-backfilled:${campaign.id}`;
      if (!await this.ctx.storage.get(backfillKey)) {
        if (campaign.sent > 0 && campaign.cursor > 0) {
          await this.env.DB.prepare(`INSERT OR IGNORE INTO notification_deliveries(campaign_id, chat_id, delivered_at)
            SELECT ?, targets.chat_id, ? FROM notification_targets targets
            WHERE targets.campaign_id = ? AND targets.chat_id <= ?
            AND NOT EXISTS (SELECT 1 FROM notification_delivery_failures failures
              WHERE failures.chat_id = targets.chat_id AND failures.updated_at >= ?)`)
            .bind(campaign.id, campaign.lastAttemptAt || Date.now(), campaign.id, campaign.cursor, campaign.at).run();
        }
        await this.ctx.storage.put(backfillKey, true);
      }
      const target = await this.env.DB.prepare("SELECT chat_id FROM notification_targets WHERE campaign_id = ? AND chat_id > ? ORDER BY chat_id LIMIT 1").bind(campaign.id, campaign.cursor).first();
      if (!target) {
        campaign.state = "done";
        campaign.finishedAt = Date.now();
        campaign.nextAttemptAt = null;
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
          body: JSON.stringify({ chatId: target.chat_id, sourceChatId: campaign.managerId, messageId: campaign.messageId, button: campaign.button || null }),
          signal: AbortSignal.timeout(20000),
        });
        result = await response.json().catch(() => null);
        if (!response.ok && !result?.permanent && !result?.fatal) result = { retryAfter: 30 };
      } catch { result = { retryAfter: 30 }; }
      if (result?.fatal) {
        campaign.state = result.reason === "configuration" ? "configuration_error" : "source_unavailable";
        campaign.lastAttemptAt = Date.now();
        campaign.nextAttemptAt = null;
        await this.ctx.storage.put("campaign", campaign);
        return;
      }
      if (result?.retryAfter || !result) {
        campaign.lastAttemptAt = Date.now();
        campaign.nextAttemptAt = Date.now() + Math.max(3, Number(result?.retryAfter) || 30) * 1000;
        await this.ctx.storage.put("campaign", campaign);
        await this.ctx.storage.setAlarm(campaign.nextAttemptAt);
        return;
      }
      campaign.lastAttemptAt = Date.now();
      if (result?.ok) {
        campaign.sent++;
        await this.env.DB.prepare("INSERT OR IGNORE INTO notification_deliveries(campaign_id, chat_id, delivered_at) VALUES (?, ?, ?)")
          .bind(campaign.id, target.chat_id, Date.now()).run();
      }
      else {
        campaign.failed++;
        const reason = ["blocked", "deactivated", "not_started", "forbidden", "unknown"].includes(result.reason) ? result.reason : "unknown";
        campaign.errors = { ...(campaign.errors || {}), [reason]: (campaign.errors?.[reason] || 0) + 1 };
        await this.env.DB.prepare("INSERT INTO notification_delivery_failures(chat_id, reason, updated_at) VALUES (?, ?, ?) ON CONFLICT(chat_id) DO UPDATE SET reason=excluded.reason, updated_at=excluded.updated_at")
          .bind(target.chat_id, reason, Date.now()).run();
      }
      campaign.cursor = target.chat_id;
      campaign.nextAttemptAt = Date.now() + INTERVAL;
      await this.ctx.storage.put("campaign", campaign);
      await this.ctx.storage.setAlarm(campaign.nextAttemptAt);
    });
  }
}
