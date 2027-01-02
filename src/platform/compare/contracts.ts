import { exact, versioned, type Site, type Versioned } from "../common.ts";

export function comparisonAction(path?: string) {
  if (path === "/compare/fetch") return "fetch";
  if (path === "/compare/ticket") return "ticket";
  if (path === "/compare/image") return "image";
}
export type ComparisonAction = NonNullable<ReturnType<typeof comparisonAction>>;

export type Quality = "SMALL" | "DETAIL";
export type TicketRequest = Versioned & { purpose: "COMPARE"; quality: Quality };
export const scopePattern = /^cmp_[A-Za-z0-9_-]{43}$/;
export const ticketPattern = /^img_[A-Za-z0-9_-]{43}$/;
export const imageCap = { SMALL: 256 * 1024, DETAIL: 768 * 1024 } as const;
export const longestSide = { SMALL: 480, DETAIL: 1024 } as const;
// A valid request whose optional larger rendition cannot be supplied.
// Site-wide throttling is still 429 and stops all operations on that site.
export const detailUnavailable = 422;
export const ticketLifetime = 60_000;
export const photoLifetime = 900_000;

// Zero is reserved for a paired view that has never had an image grant.
// Starting it is distinct from renewing an expired, previously active grant.
export function photoConsent(data:unknown, after:number) {
  return after===0 ? exact(data,["consented","start"]) && data.consented===true && data.start===true :
    exact(data,["consented","previousExpiry"]) && data.consented===true && data.previousExpiry===after;
}
export function validTicketRequest(site: Site, data: unknown): data is TicketRequest {
  return exact(data, ["service", "postId", "version", "purpose", "quality"]) && data.purpose === "COMPARE" &&
    (data.quality === "SMALL" || data.quality === "DETAIL") && versioned(data, site);
}

/** The internal build emits a single baseline JPEG without application metadata
 * other than a plain JFIF header. Do not decode arbitrary formats or dimensions. */
export function allowedImage(bytes: Uint8Array, quality: Quality) {
  if (bytes.length < 16 || bytes.length > imageCap[quality] || bytes[0] !== 255 || bytes[1] !== 216 ||
      bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return false;
  let dimensions = false;
  let pos = 2;
  while (pos + 4 < bytes.length) {
    if (bytes[pos++] !== 255) return false;
    const marker = bytes[pos++];
    const size = bytes[pos] * 256 + bytes[pos + 1];
    if (size < 2 || pos + size >= bytes.length - 2) return false;
    if (marker === 224) {
      if (size !== 16 || String.fromCharCode(...bytes.slice(pos + 2, pos + 7)) !== "JFIF\0") return false;
    } else if (marker === 192) {
      if (dimensions || size < 11 || bytes[pos + 2] !== 8) return false;
      const height = bytes[pos + 3] * 256 + bytes[pos + 4];
      const width = bytes[pos + 5] * 256 + bytes[pos + 6];
      if (!width || !height || Math.max(width, height) > longestSide[quality]) return false;
      dimensions = true;
    } else if (marker === 218) {
      if (!dimensions || size < 8) return false;
      // The build does not emit extra scans, restart markers or trailers.
      for (let i = pos + size; i < bytes.length - 2; i++) {
        if (bytes[i] === 255 && bytes[++i] !== 0) return false;
      }
      return true;
    } else if (marker !== 196 && marker !== 219) return false;
    pos += size;
  }
  return false;
}
