/**
 * Compiles the chat screen into JavaScript a browser loads, with the TypeScript
 * already used for type checking. Usage: node scripts/build-chat.ts
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

import { createHash } from "node:crypto";
import { kit } from "../src/desk/write/sample-kit.ts";
import { defaultEnd } from "../src/platform/worker/routing.ts";
import { names, publicFiles, settings } from "./sites.ts";

const flag = process.argv[2];
if (flag && flag !== "--local" && flag !== "--production") throw Error("INVALID_BUILD_MODE");
const sites = settings(flag === "--local" ? "local" : flag === "--production" ? "production" : "standalone");
const out = flag === "--production" ? process.argv[3] : flag ? "dist/local/desk" : "dist/desk";
if (!out || flag === "--production" && !/^dist\/release-[a-zA-Z0-9]+\/desk\/public$/.test(out))
  throw Error("INVALID_BUILD_DIRECTORY");
const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
execFileSync(process.execPath, [tsc, "-p", "tsconfig.chat.json", "--removeComments", "--outDir", out], { stdio: "inherit" });
copyFileSync("src/desk/chat/ui/chat.css", out + "/chat.css");
copyFileSync("src/desk/chat/ui/listening.webp", out + "/listening.webp");
const end = process.env.DEMO_END_AT ?? defaultEnd;
if (!end.endsWith("Z") || !Number.isSafeInteger(Date.parse(end))) throw Error("INVALID_DEMO_END_AT");
copyFileSync("src/platform/media/drift.jpg", join(out, "copy-sample.jpg"));
const kitDir = flag === "--local" && process.env.PLJ_LOCAL_RILEY;
if (flag === "--local") {
  for (const [name, digest] of Object.entries(kit)) {
    const file = name + ".jpg";
    const target = join(out, file);
    rmSync(target, { force: true });
    if (!kitDir) continue;
    const bytes = readFileSync(join(kitDir, file));
    if (createHash("sha256").update(bytes).digest("hex") !== digest) throw Error("INVALID_LOCAL_FIXTURE");
    writeFileSync(target, bytes);
  }
}
let html = readFileSync("src/desk/chat/ui/index.html", "utf8");
if (kitDir && process.env.PLJ_EXPANDED === "1")
  html = html.replace('<html lang="en">', '<html lang="en" data-feed="expanded">')
    .replace('id="expanded-guide" hidden', 'id="expanded-guide"');
if (kitDir) html = html.replace('id="reference-kit" hidden', 'id="reference-kit"')
  .replace('id="kit-unavailable"', 'id="kit-unavailable" hidden');
writeFileSync(out + "/index.html", html.replace("DEMO_CUTOFF", new Date(end).toISOString()));
// Use the package's browser implementation with a module-local export object.
const resolve = createRequire(import.meta.url).resolve;
const codec = ["decoder", "encoder"].map(name =>
  readFileSync(resolve("jpeg-js/lib/" + name + ".js"), "utf8"));
const license = readFileSync(resolve("jpeg-js/LICENSE"), "utf8");
writeFileSync(out + "/jpeg.js", ["/*\n" + license + "\n*/", "const window = {};",
  ...codec.map(source => "{\n" + source + "\n}"), "export const {encode,decode} = window['jpeg-js'];"].join("\n"));
// Photo comparison runs on the device. The worker loads its engine from the desk origin only.
const ort = dirname(resolve("onnxruntime-web/wasm"));
mkdirSync(out + "/ort", { recursive: true });
for (const file of ["ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"])
  copyFileSync(join(ort, file), join(out, "ort", file));
for (const name of names) {
  const files = publicFiles(name, sites);
  if (name === "DESK") for (const [file, data] of Object.entries(files))
    writeFileSync(out + "/" + file, JSON.stringify(data));
}
writeFileSync(out + "/site-config.js", "export const sites = " + JSON.stringify(sites) +
  ";\nexport const standalone = " + !flag + ";\n");
console.log("Built", out);
