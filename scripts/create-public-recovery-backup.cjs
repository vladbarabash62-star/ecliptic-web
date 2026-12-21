/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs/promises");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const JSZip = require("jszip");

const root = path.resolve(__dirname, "..");
const origin = "https://www.ecliptic.website";
const output = process.argv[2];
if (!output) throw new Error("Pass an output ZIP path");

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response;
}

function findProduct(value, slug) {
  if (!value || typeof value !== "object") return null;
  if (value.productSlug === slug && Array.isArray(value.offers)) return value;
  for (const child of Object.values(value)) {
    const found = findProduct(child, slug);
    if (found) return found;
  }
  return null;
}

function extractProduct(html, slug) {
  let flight = "";
  for (const match of html.matchAll(/self\.__next_f\.push\((\[[\s\S]*?\])\)<\/script>/g)) {
    try {
      const chunk = JSON.parse(match[1]);
      if (chunk[0] === 1 && typeof chunk[1] === "string") flight += chunk[1];
    } catch {}
  }
  for (const line of flight.split("\n")) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    try {
      const found = findProduct(JSON.parse(line.slice(colon + 1)), slug);
      if (found) return found;
    } catch {}
  }
  return null;
}

function clean(value) {
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== "$undefined").map(([k, v]) => [k, clean(v)]));
  }
  return value;
}

async function main() {
  const zip = new JSZip();
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, maxBuffer: 20000000 }).toString().split("\0").filter(Boolean);
  for (const file of new Set(files)) {
    try {
      const absolute = path.join(root, file);
      if ((await fs.stat(absolute)).isFile()) zip.file(`ecliptic-web/${file}`, await fs.readFile(absolute));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  const [{ products }, { settings }, base] = await Promise.all([
    get(`${origin}/api/products`).then(r => r.json()),
    get(`${origin}/api/settings`).then(r => r.json()),
    import("../lib/products.ts"),
  ]);
  if (!Array.isArray(products) || !products.length || !settings) throw new Error("Invalid public catalog");
  const baseBySlug = new Map(base.products.map(p => [p.slug, p]));
  const overrides = {};
  const fallback = [];
  const missingAssets = [];
  let cursor = 0;
  async function worker() {
    while (cursor < products.length) {
      const product = products[cursor++];
      if (!/^[a-z0-9-]+$/.test(product.slug)) throw new Error("Invalid product slug");
      let detail = null;
      try {
        detail = extractProduct(await (await get(`${origin}/products/${product.slug}`)).text(), product.slug);
      } catch {}
      if (!detail) fallback.push(product.slug);
      const original = baseBySlug.get(product.slug);
      overrides[product.slug] = clean({
        name: product.name,
        icon: product.icon,
        iconScale: product.iconScale,
        offerIcon: detail?.offerIcon || original?.offerIcon,
        messageTemplate: detail?.productMessageTemplate || original?.messageTemplate,
        offers: detail?.offers || product.offers,
      });
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  const slugs = new Set(products.map(p => p.slug));
  const storage = {
    hiddenBaseSlugs: base.products.filter(p => !slugs.has(p.slug)).map(p => p.slug),
    order: products.map(p => p.slug), overrides, version: 4,
  };
  const assets = new Set();
  function collect(value) {
    if (typeof value === "string" && /^\/[a-zA-Z0-9/_.,@%+-]+\.(png|webp|jpe?g|svg|ico|gif)$/i.test(value)) assets.add(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") Object.values(value).forEach(collect);
  }
  collect(storage);
  for (const asset of assets) {
    const local = path.join(root, "public", asset.slice(1));
    try {
      zip.file(`ecliptic-web/public${asset}`, await fs.readFile(local));
    } catch {
      try {
        zip.file(`ecliptic-web/public${asset}`, Buffer.from(await (await get(origin + asset)).arrayBuffer()));
      } catch { missingAssets.push(asset); }
    }
  }
  const json = value => JSON.stringify(value, null, 2);
  zip.file("ecliptic-web/backup-data/admin/products-storage.json", json(storage));
  zip.file("ecliptic-web/backup-data/admin/site-settings.json", json(settings));
  zip.file("ecliptic-web/backup-data/public-catalog-snapshot.json", json(products));
  zip.file("ecliptic-web/BACKUP-MANIFEST.json", json({
    capturedAt: new Date().toISOString(), origin, products: products.length,
    assets: assets.size, missingAssets, productsWithoutDetailProps: fallback,
    privateDataIncluded: false,
  }));
  zip.file("ecliptic-web/START-LOCAL-WINDOWS.bat", "@echo off\r\ncd /d \"%~dp0\"\r\ncall npm ci || exit /b 1\r\ncall npm run dev\r\n");
  zip.file("ecliptic-web/RESTORE-RUN-LOCAL.txt", [
    "Ecliptic Store — local recovery",
    "Install Node.js 24 and extract the entire archive.",
    "Run START-LOCAL-WINDOWS.bat, then open http://localhost:3000.",
    "Public catalog and settings are loaded from backup-data. Local admin changes to products and settings persist there.",
    "Source includes admin and bot code. Private admin records, orders, users, bot tokens and production secrets are not included.",
    "Configure local credentials and external services using your private environment settings if needed.",
    "Some detail props may fall back to source defaults. See BACKUP-MANIFEST.json.",
  ].join("\r\n"));
  await fs.writeFile(output, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } }));
  console.log(json({ output, products: products.length, assets: assets.size, missingAssets, fallback }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
