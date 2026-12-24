/** Serves the built chat screen on this machine. Usage: node scripts/desk.ts [port, default 4320] */
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const TYPES: Record<string, string> = {
  ".mjs": "text/javascript",
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".gz": "application/gzip", ".txt": "text/plain",
};
const port = Number(process.argv[2] ?? 4320);

createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  // normalize() on a rooted path cannot climb above the root.
  const path = normalize(pathname === "/" ? "/index.html" : pathname);
  const type = /^\/models\/[a-f0-9]{64}\/(0|[1-9][0-9]?)\.bin$/.test(pathname)
    ? "application/octet-stream" : TYPES[extname(path)];
  try {
    if (!type) throw new Error("not served");
    const content = await readFile(join(path.startsWith("/ocr/") ? "dist" : "dist/desk", path));
    response.writeHead(200, { "Content-Type": type.startsWith("application/") ? type : `${type}; charset=utf-8`,
      "Content-Length": content.length, "Cache-Control": "no-store" });
    response.end(content);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, "127.0.0.1", () => console.log(`Desk http://127.0.0.1:${port}`));
