/** Serves the built chat screen on this machine. Usage: node scripts/desk.ts [port, default 4320] */
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join } from "node:path";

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
  const sample = path === "/copy-sample.jpg" || root === "dist/local/desk" && /^\/(?:samples\/(?:Jordan|Casey)\/)?(?:face-[123]|original|scene)\.jpg$/.test(path);
  const type = sample ? "image/jpeg" : metadata ? "application/json" : /^\/models\/[a-f0-9]{64}\/(0|[1-9][0-9]?)\.bin$/.test(pathname)
    ? "application/octet-stream" : TYPES[extname(path)];
  try {
    if (!type) throw new Error("not served");
    const content = await readFile(join(path.startsWith("/ocr/") ? "dist" : root, path));
    response.writeHead(200, { "Content-Type": type.startsWith("application/") ? type : `${type}; charset=utf-8`,
      "Content-Length": content.length, "Cache-Control": "no-store" });
    response.end(content);
  } catch {
    response.writeHead(404).end();
  }
}
if (import.meta.main) {
  const port = Number(process.argv[2] ?? 4320);
  createServer(serveDesk).listen(port, "127.0.0.1", () => console.log(`Desk http://127.0.0.1:${port}`));
}
