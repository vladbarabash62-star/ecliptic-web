import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readLocalBackupSeed, writeLocalBackupSeed } from "./localBackupSeed";

const FALLBACK_DIR = join(tmpdir(), "ecliptic-store");

declare global {
  var __eclipticAdminFallback: Record<string, unknown> | undefined;
}

function memoryStore() {
  if (!globalThis.__eclipticAdminFallback) {
    globalThis.__eclipticAdminFallback = {};
  }

  return globalThis.__eclipticAdminFallback;
}

function filePath(name: string) {
  return join(FALLBACK_DIR, `${name}.json`);
}

const localSeeds: Record<string, string> = {
  "customer-store-v1": "customers/store-v1.json",
  "telegram-login-v1": "customers/telegram-login-v1.json",
  "telegram-manager-chat-v1": "customers/telegram-manager-chat-v1.json",
  "telegram-account-safety-emojis-v1": "customers/telegram-account-safety-emojis-v1.json",
  "telegram-stars-drafts-v1": "customers/telegram-stars-drafts-v1.json",
};

export async function readAdminFallback<T>(name: string): Promise<T | null> {
  const memory = memoryStore();
  if (memory[name]) return memory[name] as T;

  if (localSeeds[name]) {
    const seed = await readLocalBackupSeed<T>(localSeeds[name]);
    if (seed) {
      memory[name] = seed;
      return seed;
    }
  }

  try {
    const raw = await readFile(filePath(name), "utf8");
    const parsed = JSON.parse(raw) as T;
    memory[name] = parsed;
    return parsed;
  } catch {
    return null;
  }
}

export async function writeAdminFallback(name: string, value: unknown) {
  const memory = memoryStore();
  memory[name] = value;

  if (!process.env.VERCEL && !process.env.BLOB_READ_WRITE_TOKEN && !process.env.CLOUDFLARE_ANALYTICS_URL && localSeeds[name]) {
    await writeLocalBackupSeed(localSeeds[name], value);
    return;
  }

  try {
    await mkdir(FALLBACK_DIR, { recursive: true });
    await writeFile(filePath(name), JSON.stringify(value), "utf8");
  } catch {
    // Serverless disk is best-effort; memory still keeps the current instance responsive.
  }
}
