/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs/promises");
const JSZip = require("jszip");

async function main() {
  const [basePath, sitePath, botPath, outputPath, recoveryPath] = process.argv.slice(2);
  if (!outputPath) throw new Error("Pass base ZIP, authenticated site ZIP, bot JSON and output ZIP");
  const base = await JSZip.loadAsync(await fs.readFile(basePath));
  const site = await JSZip.loadAsync(await fs.readFile(sitePath));
  const root = "ecliptic-web-main/";
  const target = "ecliptic-web/";
  const bot = JSON.parse(await fs.readFile(botPath, "utf8"));
  const recovery = recoveryPath ? JSON.parse(await fs.readFile(recoveryPath, "utf8")) : null;
  if (recovery && recovery.kind !== "ecliptic-admin-backup") throw new Error("Unexpected recovery format");
  const admin = JSON.parse(await site.file(root + "ecliptic-admin-data.json").async("string"));
  if (admin.kind !== "ecliptic-admin-backup" || bot.kind !== "ecliptic-telegram-bot-settings-backup") {
    throw new Error("Unexpected export format");
  }
  for (const [name, entry] of Object.entries(site.files)) {
    if (entry.dir || !name.startsWith(root)) continue;
    const relative = name.slice(root.length);
    if (relative.startsWith("backup-data/") || relative.startsWith("public/") || relative === "ecliptic-admin-data.json") {
      base.file(target + relative, await entry.async("nodebuffer"));
    }
  }
  base.file(target + "ecliptic-telegram-bot-settings.json", JSON.stringify(bot, null, 2));
  if (recovery) {
    base.file(target + "private/production-recovery.json", JSON.stringify(recovery, null, 2));
    for (const key of ["telegram-account-safety-emojis-v1", "telegram-stars-drafts-v1"]) {
      if (recovery.state?.[key]) {
        base.file(target + `backup-data/customers/${key}.json`, JSON.stringify(recovery.state[key], null, 2));
      }
    }
  }
  if (bot.bot?.accountNotice && !recovery?.state?.["telegram-account-safety-emojis-v1"]) {
    const notice = bot.bot.accountNotice;
    base.file(target + "backup-data/customers/telegram-account-safety-emojis-v1.json", JSON.stringify({
      ids: notice.emojiIds || [], template: notice.template || undefined,
      entities: notice.entities || [], updatedAt: bot.generatedAt, version: 1,
    }, null, 2));
  }
  const manifest = JSON.parse(await base.file(target + "BACKUP-MANIFEST.json").async("string"));
  Object.assign(manifest, {
    authenticatedExportAt: admin.generatedAt, privateDataIncluded: true,
    botSettingsIncluded: true, productionSecretsIncluded: Boolean(recovery && Object.keys(recovery.environment || {}).length),
    productsWithoutDetailProps: [], analyticsEvents: admin.analytics?.events?.length || 0,
  });
  base.file(target + "BACKUP-MANIFEST.json", JSON.stringify(manifest, null, 2));
  base.file(target + "RESTORE-RUN-LOCAL.txt", [
    "Ecliptic Store — local recovery",
    "Install Node.js 24, extract the archive and run START-LOCAL-WINDOWS.bat.",
    "Open http://localhost:3000 and /admin.",
    "Authenticated admin data, catalog, settings, analytics, customer data and bot settings are included.",
    recovery ? "private/production-recovery.json contains production credentials. Keep this archive private. Do not enable production credentials in a local copy unless you intend to connect to live services." : "Production credentials are not included.",
    "This archive contains private customer and analytics data. Store it securely.",
  ].join("\r\n"));
  await fs.writeFile(outputPath, await base.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } }));
  console.log(JSON.stringify({ outputPath, products: admin.products.length, analyticsEvents: admin.analytics?.events?.length || 0 }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
