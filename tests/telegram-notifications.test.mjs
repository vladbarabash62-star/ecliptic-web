import test from "node:test";
import assert from "node:assert/strict";
import { parseNotificationDate, isNotificationManager } from "../lib/telegramNotifications.ts";
import { NotificationDispatcher } from "../cloudflare/analytics/notifications.mjs";

test("dates use Chisinau time and reject invalid or past values", () => {
  assert.equal(parseNotificationDate("23.12.2099 22.13"), Date.parse("2099-12-23T20:13:00Z"));
  assert.equal(parseNotificationDate("31.02.2099 22:13"), null);
  assert.equal(parseNotificationDate("23.12.2000 22:13"), null);
  assert.equal(parseNotificationDate("23.12.2099 25:13"), null);
  assert.equal(isNotificationManager({ id: 12, username: "ecliptic_store_pmr" }, 13), false);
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
  assert.equal((await action({ action: "input", messageId: 10 }))[1].step, "date");
  const at = Date.now() + 60000;
  assert.equal((await action({ action: "input", at }))[1].step, "confirm");
  assert.equal(alarm, undefined);
  assert.equal((await action({ action: "confirm" }))[1].total, 2);
  assert.equal(alarm, at);
  assert.equal(data.get("campaign").messageId, 10);
  assert.equal((await action({ action: "stop" }))[0], 200);
  assert.equal(alarm, undefined);
});
