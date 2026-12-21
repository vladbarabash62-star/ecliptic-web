import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
const publicApi = readFileSync(join(rootDir, "app", "api", "analytics", "route.ts"), "utf8");
const adminApi = readFileSync(join(rootDir, "app", "api", "admin", "analytics", "route.ts"), "utf8");
const adminPage = readFileSync(join(rootDir, "app", "admin", "route.ts"), "utf8");
const tracker = readFileSync(join(rootDir, "app", "components", "AnalyticsTracker.tsx"), "utf8");
const analyticsWorker = readFileSync(join(rootDir, "cloudflare", "analytics", "worker.mjs"), "utf8");

assert.match(publicApi, /checkRateLimit\("analytics", 5000, 60\)/);
assert.match(publicApi, /HINCRBY", ANALYTICS_TOTALS_KEY, "total", "1"/);
assert.match(publicApi, /HINCRBY", ANALYTICS_ACTIONS_KEY, event\.type, "1"/);
assert.match(publicApi, /HINCRBY", ANALYTICS_PRODUCTS_KEY, event\.product, "1"/);
assert.match(publicApi, /ipAddress = forwardedFor \|\| realIp \|\| undefined/);
assert.match(publicApi, /ipAddress,/);

assert.match(adminApi, /const DEFAULT_EVENTS_LIMIT = 1000;/);
assert.match(adminApi, /const MAX_EVENTS_LIMIT = 5000;/);
assert.match(adminApi, /"LRANGE", ANALYTICS_KEY, String\(offset\), String\(offset \+ limit - 1\)/);
assert.match(adminApi, /totalStored: Number\(result\?\.\[1\]\?\.result \|\| 0\) \|\| 0/);
assert.match(adminApi, /"LLEN", ANALYTICS_KEY/);
assert.match(adminApi, /pagination: \{/);
assert.match(adminApi, /"HGETALL", ANALYTICS_TOTALS_KEY/);
assert.match(adminApi, /"HGETALL", ANALYTICS_ACTIONS_KEY/);
assert.match(adminApi, /"HGETALL", ANALYTICS_PRODUCTS_KEY/);
assert.match(adminApi, /summary: \{/);
assert.match(analyticsWorker, /SELECT data FROM events ORDER BY time DESC/);
assert.doesNotMatch(analyticsWorker, /SELECT data FROM events ORDER BY time DESC LIMIT 5000/);
assert.match(analyticsWorker, /chart-snapshot/);
assert.match(adminApi, /body\.snapshot/);

assert.match(adminPage, /var analyticsSummary = \{ total: 0, views: 0, buys: 0, telegram: 0, actions: \{\}, products: \{\} \};/);
assert.match(adminPage, /page_view: 'Просмотр страницы'/);
assert.match(adminPage, /buy_click: 'Нажали «Купить»'/);
assert.match(adminPage, /Переход в Telegram/);
assert.match(adminPage, /IP-метка:/);
assert.match(adminPage, /IP: /);
assert.match(adminPage, /<th>Посетитель<\/th>/);
assert.match(adminPage, /slice\(0, 8\) \+ '\.\.\.'/);
assert.match(adminPage, /loadMoreEventsBtn/);
assert.match(adminPage, /analyticsEvents\.map/);
assert.match(adminPage, /analyticsEvents\.concat/);
assert.match(adminPage, /loadAnalytics\(analyticsPagination\.nextOffset \|\| analyticsEvents\.length\)/);
assert.match(adminPage, /chartWeeklyEvents/);
assert.match(adminPage, /type === 'all_events'/);
assert.match(adminPage, /totalEvents\.toLocaleString\('ru-RU'\)/);
assert.doesNotMatch(adminPage, /totalEvents % 10000/);
assert.match(adminPage, /while \(pagination\.hasMore\)/);

assert.match(tracker, /navigator\.sendBeacon/);
assert.match(tracker, /new Blob\(\[payload\], \{ type: "application\/json" \}\)/);
