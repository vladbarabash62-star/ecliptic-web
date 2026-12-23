import test from "node:test";
import assert from "node:assert/strict";
import { parseNotificationDate, isNotificationManager, notificationButtonMarkup, formatNotificationStatus } from "../lib/telegramNotifications.ts";
import { NotificationDispatcher } from "../cloudflare/analytics/notifications.mjs";

test("dates use Chisinau time and reject invalid or past values", () => {
  assert.equal(parseNotificationDate("23.12.2099 22.13"), Date.parse("2099-12-23T20:13:00Z"));
  assert.equal(parseNotificationDate("31.02.2099 22:13"), null);
  assert.equal(parseNotificationDate("23.12.2000 22:13"), null);
  assert.equal(parseNotificationDate("23.12.2099 25:13"), null);
  assert.equal(isNotificationManager({ id: 12, username: "ecliptic_store_pmr" }, 13), false);
  assert.equal(notificationButtonMarkup({ text: "Сайт", url: "javascript:alert(1)" }), undefined);
  assert.equal(notificationButtonMarkup({ text: "Сайт", url: "https://example.com" }).inline_keyboard[0][0].text, "Сайт");
});

test("draft requires confirmation before an alarm is set", async () => {
  const data = new Map();
  let alarm;
  const storage = {
    get: async key => data.get(key), put: async (key, value) => data.set(key, value),
    delete: async key => data.delete(key), setAlarm: async value => { alarm = value; },
    deleteAlarm: async () => { alarm = undefined; },
  };
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() { return sql.includes("COUNT") ? { n: 2 } : null; },
        async run() { return {}; },
      };
    },
    async batch() {},
  };
  const dispatcher = new NotificationDispatcher({ storage }, { DB: db });
  async function action(body) {
    const response = await dispatcher.fetch(new Request("https://internal/", {
      method: "POST", body: JSON.stringify({ managerId: 123, ...body }),
    }));
    return [response.status, await response.json()];
  }
  assert.equal((await action({ action: "start" }))[1].step, "content");
  assert.equal((await action({ action: "input", messageId: 10 }))[1].step, "options");
  assert.equal((await action({ action: "button" }))[1].step, "label");
  assert.equal((await action({ action: "input", text: "Получить скидку" }))[1].step, "url");
  assert.equal((await action({ action: "input", text: "bad" }))[1].step, "invalid_url");
  assert.equal((await action({ action: "input", text: "https://www.ecliptic.website/" }))[1].step, "preview");
  assert.equal((await action({ action: "get_preview" }))[1].messageId, 10);
  assert.equal((await action({ action: "previewed" }))[1].step, "date");
  const at = Date.now() + 60000;
  assert.equal((await action({ action: "input", at }))[1].step, "confirm");
  assert.equal(alarm, undefined);
  assert.equal((await action({ action: "confirm" }))[1].total, 2);
  assert.equal(alarm, at);
  assert.equal(data.get("campaign").messageId, 10);
  assert.equal(data.get("campaign").button.text, "Получить скидку");
  assert.equal((await action({ action: "stop" }))[0], 200);
  assert.equal(alarm, undefined);
});

test("legacy errors remain explicitly unclassified", () => {
  const status = formatNotificationStatus({ state: "running", at: Date.now(), sent: 121, failed: 158, total: 1298 });
  assert.match(status, /Без сохранённой причины — 158/);
  assert.match(status, /Отправлено: 121 из 1298/);
});
