"use client";

export type CustomerUser = {
  id: string;
  provider: "google" | "telegram";
  name: string;
  username?: string;
  email?: string;
  avatar?: string;
};

let cachedAt = 0;
let cachedUser: CustomerUser | null = null;
let inFlight: Promise<CustomerUser | null> | null = null;

export function getClientCustomerUser(force = false) {
  if (inFlight) return inFlight;
  if (!force && Date.now() - cachedAt < 300_000) return Promise.resolve(cachedUser);

  inFlight = fetch("/api/auth/me", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) return null;
      const payload = await response.json().catch(() => ({}));
      return (payload.user || null) as CustomerUser | null;
    })
    .catch(() => null)
    .then((user) => {
      cachedUser = user;
      cachedAt = Date.now();
      return user;
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}
