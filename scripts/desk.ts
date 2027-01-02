/** Serves the built chat screen on this machine. Usage: node scripts/desk.ts [port, default 4320] */
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join } from "node:path";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { models, publicPart, wirePart, wireSize, type ModelName } from "../src/desk/investigation/model-versions.ts";
import { packetOptions, shufflePacket } from "./build-models.ts";

const compress = promisify(gzip);
// The local server builds packets on demand. Share just the in-progress
// read and integrity check when several packets use the same raw part.
const reads = new Map<string, Promise<Buffer>>();

// Keep dist/desk and the expanded rehearsal in their original format. Only
// the same versioned packet URLs that a production build emits are public.
async function localPacket(root: string, path: string) {
  const [, , id, , part, segment] = path.split("/");
  const name = (Object.keys(models) as ModelName[]).find(key => models[key].id === id);
  const index = Number(part), packet = Number(segment?.split(".")[0]);
  if (!name || "/" + wirePart(name,index,packet) !== path) throw Error("Invalid model transfer");
  const file = join(root, publicPart(name,index));
  let pending = reads.get(file);
  if (!pending) {
    pending = readFile(file).then(bytes => {
      if (createHash("sha256").update(bytes).digest("hex") !== models[name].parts[index])
        throw Error("Wrong model part");
      return bytes;
    }).finally(() => reads.delete(file));
    reads.set(file,pending);
  }
  const bytes = await pending;
  return compress(shufflePacket(bytes.subarray(packet*wireSize,(packet+1)*wireSize)),packetOptions);
}

const TYPES: Record<string, string> = {
  ".webp": "image/webp", ".wasm": "application/wasm", ".mjs": "text/javascript",
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".gz": "application/gzip", ".txt": "text/plain",
};
export async function serveDesk(request: IncomingMessage, response: ServerResponse, root = "dist/desk") {
  const pathname = (request.url ?? "/").split("?")[0];
  if (!["GET", "HEAD"].includes(request.method ?? "") || !/^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*[a-zA-Z0-9_.-]*$/.test(pathname)
      || pathname.includes("..")) return response.writeHead(404).end();
  const path = pathname === "/" ? "/index.html" : pathname;
  const metadata = path === "/agent-manifest.json" || path === "/desk.network.json";
  if (metadata) response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  const sample = /^\/(?:copy-sample|face-[123]|original|scene)\.jpg$/.test(path);
  const model = path.startsWith("/models/");
  const type = sample ? "image/jpeg" : /^\/desk-story-[1-6]\.png$/.test(path) ? "image/png" : metadata ? "application/json" : model
    ? "application/octet-stream" : TYPES[extname(path)];
  try {
    if (!type) throw new Error("not served");
    const content = model ? await localPacket(root,path) : await readFile(join(path.startsWith("/ocr/") ? "dist" : root, path));
    response.writeHead(200, { "Content-Type": type.startsWith("application/") ? type : `${type}; charset=utf-8`,
      "Content-Length": content.length, "Cache-Control": "no-store" });
    response.end(content);
  } catch {
    response.writeHead(404).end();
  }
}
if (import.meta.main) {
  const port = Number(process.argv[2] ?? 4320);
  createServer((request,response)=>{
    response.setHeader("Document-Isolation-Policy", "isolate-and-require-corp");
    return serveDesk(request,response);
  }).listen(port, "127.0.0.1", () => console.log(`Desk http://127.0.0.1:${port}`));
}
