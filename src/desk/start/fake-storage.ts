import type { CaseIdStorage } from "./contract.ts";

/** In-memory stand-in for localStorage; `saved` exposes what was written. */
export function memoryStorage() {
  const saved = new Map<string, string>();
  return {
    saved,
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  };
}

/** Reads from `storage`, but every write fails as when the quota is used up. */
export function fullStorage(storage: CaseIdStorage): CaseIdStorage {
  return {
    getItem: (key) => storage.getItem(key),
    setItem: () => {
      throw new DOMException("storage is full", "QuotaExceededError");
    },
  };
}

/** Writes to `storage`, but every read fails as when access is denied. */
export function blockedStorage(storage: CaseIdStorage): CaseIdStorage {
  return {
    getItem: () => {
      throw new DOMException("access denied", "SecurityError");
    },
    setItem: (key, value) => storage.setItem(key, value),
  };
}
