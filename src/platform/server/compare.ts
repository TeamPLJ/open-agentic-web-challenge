import { readFileSync } from "node:fs";
import type { Library } from "../fixtures/catalog.ts";
import { comparisonAuthority } from "../compare/authority.ts";
import { readAssets, root, type Resolve } from "../compare/assets.ts";
import { body, fail, json, type Req, type Res } from "./http.ts";

export function compareEndpoint(db: Library, desk: string, valid = () => true, persist = () => {}, expanded?: Resolve) {
  let manifest: unknown;
  try { manifest = JSON.parse(readFileSync(new URL("manifest.json", root), "utf8")); }
  catch { /* missing or damaged assets leave comparison unavailable */ }
  const classic = readAssets(manifest);
  const auth = comparisonAuthority(db, (name, quality) => expanded?.(name, quality) ?? classic(name, quality));
  async function handle(req: Req, res: Res) {
    const path = req.url === "/compare/ticket" ? "ticket" : req.url === "/compare/image" ? "image" : undefined;
    if (!path || !desk || req.headers.origin !== desk || req.headers.cookie !== undefined ||
        req.headers.authorization !== undefined || req.headers["x-demo-view"] !== undefined) return fail(res, 403);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Origin", desk);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Compare-Scope");
    if (req.method === "OPTIONS") {
      const headers = String(req.headers["access-control-request-headers"] ?? "").toLowerCase().split(",").filter(Boolean);
      if (req.headers["access-control-request-method"] !== "POST" ||
          headers.some(h => !["content-type", "x-compare-scope", "cache-control"].includes(h.trim()))) return fail(res, 403);
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Compare-Scope, Cache-Control");
      res.setHeader("Access-Control-Max-Age", "60");
      res.writeHead(204).end();
      return;
    }
    if (req.method !== "POST") return fail(res, 405);
    const scope = req.headers["x-compare-scope"];
    if (typeof scope !== "string") return fail(res, 403);
    const input = await body(req);
    if (!valid()) return fail(res, 403);
    const result = await auth.request(path, scope, input);
    if (!valid()) {
      if ("bytes" in result) result.bytes?.fill(0);
      return fail(res, 403);
    }
    persist();
    if ("value" in result) return json(res, 200, result.value);
    if ("retryAfter" in result) {
      res.setHeader("Retry-After", String(result.retryAfter))
      res.setHeader("Access-Control-Expose-Headers", "Retry-After")
      return fail(res, result.status);
    }
    if (!("bytes" in result)) return fail(res, result.status);
    const bytes = result.bytes;
    if (res.destroyed) { bytes.fill(0); return; }
    res.once("close", () => bytes.fill(0));
    res.writeHead(200, { "Content-Type": "image/jpeg", "Content-Length": bytes.byteLength });
    res.end(bytes, () => bytes.fill(0));
  }
  return { handle, ...auth };
}
