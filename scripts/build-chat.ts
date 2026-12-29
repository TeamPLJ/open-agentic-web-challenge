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
import { localModels } from "../src/site-config.ts";
import { installNotices } from "./deploy-notices.mjs";
import { defaultEnd, parseEnd } from "../src/platform/worker/routing.ts";
import { names, publicFiles, settings } from "./sites.ts";

const flag = process.argv[2];
if (flag && flag !== "--local" && flag !== "--production") throw Error("INVALID_BUILD_MODE");
const sites = settings(flag === "--local" ? "local" : flag === "--production" ? "production" : "standalone");
const out = flag === "--production" ? process.argv[3] : flag ? "dist/local/desk" : "dist/desk";
if (!out || flag === "--production" && !/^dist\/release-[a-zA-Z0-9]+\/desk\/public$/.test(out))
  throw Error("INVALID_BUILD_DIRECTORY");
const end = process.env.DEMO_END_AT ?? defaultEnd;
parseEnd(end);
const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
execFileSync(process.execPath, [tsc, "-p", "tsconfig.chat.json", "--removeComments", "--outDir", out], { stdio: "inherit" });
copyFileSync("src/desk/chat/ui/chat.css", out + "/chat.css");
copyFileSync("src/desk/chat/ui/listening.webp", out + "/listening.webp");
copyFileSync("src/platform/media/drift.jpg", join(out, "copy-sample.jpg"));
const samples = flag === "--local" && process.env.PLJ_SAMPLES_DIR;
const kitDir = flag === "--local" && (process.env.PLJ_LOCAL_RILEY || (samples && join(samples, "Riley")));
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
const expanded = flag === "--production" ? process.env.PLJ_FEED_EDITION === "festival"
  : flag === "--local" && process.env.PLJ_EXPANDED === "1";
if (expanded) {
  html = html.replace('<html lang="en">', '<html lang="en" data-feed="expanded">');
  if (kitDir) html = html.replace('id="expanded-guide" hidden', 'id="expanded-guide"');
  else html = html.replace(/<p id="kit-unavailable">[^<]+<\/p>/,
    '<p id="kit-unavailable">This demo uses the expanded feeds. The fictional Riley kit is supplied separately. ' +
    'If you have it, select face comparison only, connect both sites and choose the three face photos together. ' +
    'Review each post before approving a report. For a copy search, use the Weave sample above.</p>');
}
if (kitDir) html = html.replace('id="reference-kit" hidden', 'id="reference-kit"')
  .replace('id="kit-unavailable"', 'id="kit-unavailable" hidden');
if (flag === "--local") {
  // Only these fixed fictional kits may be downloaded from an opted-in local build.
  const { kits } = JSON.parse(readFileSync("scripts/people-release.json", "utf8"));
  const groups: string[] = [];
  for (const person of ["Jordan", "Casey"]) {
    const links: string[] = [];
    for (const [index, name] of ["face-1", "face-2", "face-3", "original", "scene"].entries()) {
      const file = name + ".jpg";
      const path = "samples/" + person + "/" + file;
      const target = join(out, path);
      rmSync(target, {force:true});
      if (!samples) continue;
      const bytes = readFileSync(join(samples, person, file));
      if (createHash("sha256").update(bytes).digest("hex") !== kits[person][index]) throw Error("INVALID_LOCAL_FIXTURE");
      mkdirSync(dirname(target), {recursive:true});
      writeFileSync(target, bytes);
      links.push(`<a href="${path}" download="${person}-${file}">${name.replace("-", " ")}</a>`);
    }
    if (samples) groups.push(`<p>${person} · ${links.join(" · ")}</p>`);
  }
  if (samples) html = html.replace('<a href="scene.jpg" download>Scene</a>',
    '$&<p>Other fictional adults for local searches. Use one person per case. Registration requires Riley.</p>' + groups.join(""));
}
writeFileSync(out + "/index.html", html.replace("DEMO_CUTOFF", new Date(end).toISOString()));
// Development servers share /ocr/ from dist. Production assembly uses its
// isolated public/ocr folder and checks both notices before any release.
if (flag !== "--production") {
  if (process.env.PLJ_NOTICE_DIR) installNotices(out,process.env.PLJ_NOTICE_DIR,"dist/ocr");
  else rmSync(join(out,"model-notices.txt"),{force:true});
}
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
  ";\nexport const standalone = " + !flag + ";\nexport const localModels = " + JSON.stringify(flag === "--production" ? [] : localModels) + ";\n");
console.log("Built", out);
