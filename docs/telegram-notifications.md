# Telegram notifications

The manager opens the bot and sends `/kom`. Choose **Уведомления**, send the original
message, then enter a future date such as `23.12.2026 22:13`. Dates use
Europe/Chisinau. Confirm **Запланировать** to schedule. The status screen shows
progress and can stop the campaign. Sending begins at the requested time or later
if the platform is delayed, with at least three seconds between successful attempts.
Telegram's retry-after is respected. A deleted or uncopyable source stops the campaign.
The status screen also opens a paginated list of users who successfully received the
current campaign. Telegram usernames are shown when available; otherwise the user's
name is shown. New successful deliveries are recorded as the campaign runs.

The bot copies the original message through Telegram's copyMessage API. This retains
media and supported entities, subject to Telegram's copying restrictions. A message
must remain available in the manager's private chat with the bot until delivery ends.
Albums are not supported as a single message. Blocked/deactivated chats are skipped.

New private /start chats are registered. Existing chat history and Telegram site
accounts are used to recover known candidate chat IDs. Telegram does not provide a
complete historical list of bot starters, so unknown old chats cannot be recovered.
The recipient list is snapshotted at confirmation. The manager is excluded.

## Deployment

Deploy the Next.js application and the existing `ecliptic-analytics` Worker together.
The worker needs the included Durable Object migration and the existing D1 binding.
Run Wrangler from the repository root:

    node node_modules/wrangler/bin/wrangler.js deploy --config cloudflare/analytics/wrangler.jsonc

The existing `CLOUDFLARE_ANALYTICS_URL` and `CLOUDFLARE_ANALYTICS_SECRET` must point to
the worker and match its `ANALYTICS_BRIDGE_SECRET`. The existing Telegram webhook
must be configured with `TELEGRAM_WEBHOOK_SECRET`. The worker calls the protected
site delivery endpoint using the bridge secret, so the bot token stays on the site.
The configured site bot token must belong to `@Ecliptic_Store_BOT`. Set
`TELEGRAM_NOTIFICATION_BOT_USERNAME` only if the intended bot has a different name.
Set `TELEGRAM_NOTIFICATION_MANAGER_ID` to the manager's numeric Telegram user ID.
Without it, the existing manager username `ecliptic_store_pmr` is used.

The dispatcher is at-least-once on infrastructure failure. A crash after Telegram
accepts a copy but before the cursor is saved can produce a duplicate. Avoid
restarting or changing the source during delivery.
