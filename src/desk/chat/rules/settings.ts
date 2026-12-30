import { isLocal } from "../../../runtime/router/model-profiles.ts";
import { namesUser } from "../../../runtime/router/names-user.ts";
import { isPlainRecord } from "../../eligibility/check-eligibility.ts";
import type { ChatRule, Settings } from "./contract.ts";
import { STOP } from "./stop.ts";

const NAMES = new Set<PropertyKey>(["mode", "provider", "model"]);

/** The settings as a new object, or nothing if anything but the three names and their text is in them. */
function readSettings(value: unknown): Settings | undefined {
  if (!isPlainRecord(value)) return undefined;
  if (!Reflect.ownKeys(value).every((name) => NAMES.has(name))) return undefined;
  // Each value is read once.
  const settings = { ...value };
  if (!Object.values(settings).every((text) => typeof text === "string" && text.trim())) return undefined;
  const { mode } = settings;
  if (mode !== "BYOK" && !(mode === "LOCAL" && typeof settings.provider === "string" && isLocal(settings.provider) && settings.model) && !(mode === "DEFAULT" && Object.keys(settings).length === 1)) return undefined;
  const { provider } = settings as Settings;
  if (provider !== undefined && namesUser(provider)) return undefined;
  return settings as Settings;
}

export const settingsRule: ChatRule = ({ public: isPublic, settings }) => {
  if (settings === undefined) return undefined;
  const read = isPublic === true ? readSettings(settings) : undefined;
  return read ? { settings: read } : STOP();
};
