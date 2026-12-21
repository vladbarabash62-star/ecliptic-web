import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

const SEED_ROOT = "backup-data";

export const LOCAL_PRODUCTS_SEED = "admin/products-storage.json";
export const LOCAL_SETTINGS_SEED = "admin/site-settings.json";
export const LOCAL_ANALYTICS_SEED = "admin/analytics-events-v2.json";

export async function readLocalBackupSeed<T>(relativePath: string): Promise<T | null> {
  if (process.env.VERCEL) return null;

  try {
    const raw = await readFile(join(process.cwd(), SEED_ROOT, relativePath), "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function writeLocalBackupSeed(relativePath: string, value: unknown) {
  if (process.env.VERCEL) throw new Error("Local backup writes are disabled on Vercel");
  const destination = join(process.cwd(), SEED_ROOT, relativePath);
  await mkdir(dirname(destination), { recursive: true });
  const temporary = `${destination}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(value, null, 2), "utf8");
  await rename(temporary, destination);
}
