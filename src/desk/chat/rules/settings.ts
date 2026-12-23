import { isPlainRecord } from "../../eligibility/check-eligibility.ts";
import type { ChatRule, Settings } from "../types.ts";
import { STOP } from "./stop.ts";

const NAMES = new Set<PropertyKey>(["mode", "provider", "model"]);

/** Whether an address names a user, as in `user:password@host`. The scheme may be left out. */
export function namesUser(address: string): boolean {
  const [authority = ""] = address.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split(/[/?#]/);
  if (authority.includes("@")) return true;
  // A browser also reads a user out of forms such as `https:user@host`.
  const url = URL.canParse(address) ? new URL(address) : undefined;
  return Boolean(url?.username || url?.password);
}

/** The settings as a new object, or nothing if anything but the three names and their text is in them. */
function readSettings(value: unknown): Settings | undefined {
  if (!isPlainRecord(value)) return undefined;
  if (!Reflect.ownKeys(value).every((name) => NAMES.has(name))) return undefined;
  // Each value is read once.
  const settings = { ...value };
  if (!Object.values(settings).every((text) => typeof text === "string" && text.trim())) return undefined;
  const { mode } = settings;
  if (mode !== "BYOK" && !(mode === "DEFAULT" && Object.keys(settings).length === 1)) return undefined;
  const { provider } = settings as Settings;
  if (provider !== undefined && namesUser(provider)) return undefined;
  return settings as Settings;
}

export const settingsRule: ChatRule = ({ public: isPublic, settings }) => {
  if (settings === undefined) return undefined;
  const read = isPublic === true ? readSettings(settings) : undefined;
  return read ? { settings: read } : STOP();
};
