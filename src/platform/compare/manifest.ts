import { createHash } from "node:crypto";
import { allowedImage, imageCap, type Quality } from "./contracts.ts";
import { exact, positive, type Site } from "../common.ts";
import { festival, scheduled } from "../fixtures/festival.ts";

export const files = ["harbour", "rail", "isle", "forest", "drift", "lasttrain", "polar"] as const;
/** Classic assets are always available. A festival Worker resolves only its own extra media. */
export function mediaFor(site: Site, edition: "classic" | "festival" = "classic"): readonly string[] {
  if (edition === "classic") return files;
  if (edition !== "festival") throw Error("INVALID_FEED_EDITION");
  const extras = [...festival, ...scheduled].filter(e => (e.service === "VIDEO") === (site === "VIDEO")).map(e => e.media);
  if (extras.some(id => !/^m[a-f0-9]{12}$/.test(id)) || new Set(extras).size !== extras.length)
    throw Error("Invalid media id");
  return [...files, ...extras];
}
export const digest = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

export type Asset = { length: number; id: string; load(): Promise<Uint8Array> };
export type Resolve = (name: string, quality: Quality) => Asset | undefined;

/** No path from a request or an MCP response reaches asset storage. A missing
 * derivative is an unavailable check. Never fall back to the original file. */
export function comparisonAssets(manifest: unknown, load: (id: string) => Promise<Uint8Array>, allowed: readonly string[] = files): Resolve {
  return (name, quality) => {
    if (!allowed.includes(name) || !manifest || typeof manifest !== "object") return;
    const key = name + "." + quality;
    const entry = (manifest as Record<string, unknown>)[key];
    if (!exact(entry, ["length", "id"]) || !positive(entry.length) || entry.length > imageCap[quality] ||
        typeof entry.id !== "string" || !/^[a-f0-9]{64}$/.test(entry.id)) return;
    const { length, id } = entry;
    return { length, id, async load() {
      const data = await load(id);
      if (data.length !== length || digest(data) !== id || !allowedImage(data, quality)) {
        data.fill(0);
        throw Error("Unavailable comparison asset");
      }
      return data;
    } };
  };
}
