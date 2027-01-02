/**
 * Compiles the chat screen into JavaScript a browser loads, with the TypeScript
 * already used for type checking. Usage: node scripts/build-chat.ts
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

import { createHash } from "node:crypto";
import { INTAKE_INSTRUCTIONS, INTAKE_OPERATIONS, PROCEDURES } from "../src/desk/chat/intake-definition.ts";
import { kit } from "../src/desk/write/sample-kit.ts";
import { festivalEdition } from "../src/platform/fixtures/festival.ts";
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
writeFileSync(join(out,"desk/chat/intake-definition.js"),
  "export const PROCEDURES = " + JSON.stringify(PROCEDURES) + ";\n" +
  "export const INTAKE_OPERATIONS = Object.freeze(" + JSON.stringify(INTAKE_OPERATIONS) + ");\n" +
  "export const INTAKE_INSTRUCTIONS = " + JSON.stringify(INTAKE_INSTRUCTIONS) + ";\n");
copyFileSync("src/desk/chat/ui/chat.css", out + "/chat.css");
const story = "src/desk/chat/ui/how-it-works";
for (const ext of ["html", "css", "mjs"]) copyFileSync(story + "." + ext, join(out, "how-it-works." + ext));
// Only the reviewed full screenshots referenced in the static introduction.
const storyHtml = readFileSync(story + ".html", "utf8");
for (const number of [1,2,3,4,5,6]) {
  const file = "desk-story-" + number + ".png";
  if (storyHtml.includes('src="' + file + '"')) copyFileSync(join(dirname(story),file), join(out,file));
  else rmSync(join(out,file), {force:true});
}
copyFileSync("src/desk/chat/ui/listening.webp", out + "/listening.webp");
copyFileSync("src/platform/media/drift.jpg", join(out, "copy-sample.jpg"));
// Use only the five release-pinned Riley files, never the sample directory.
const samples = process.env.PLJ_SAMPLES_DIR;
const kitDir = (flag === "--local" && process.env.PLJ_LOCAL_RILEY) || (samples && join(samples, "Riley"));
const release = JSON.parse(readFileSync("scripts/people-release.json", "utf8"));
const selected = ["face-1", "face-2", "face-3", "original", "scene"] as const;
if (release.edition !== festivalEdition || release.kits.Riley.length !== selected.length ||
    selected.some((name,index) => kit[name] !== release.kits.Riley[index])) throw Error("KIT_EDITION_MISMATCH");
for (const name of selected) {
  const file = name + ".jpg";
  const target = join(out, file);
  rmSync(target, { force:true });
  if (!kitDir) continue;
  const bytes = readFileSync(join(kitDir, file));
  if (createHash("sha256").update(bytes).digest("hex") !== kit[name]) throw Error("INVALID_LOCAL_FIXTURE");
  writeFileSync(target, bytes);
}
// Clear individual outputs from previous local builds. No other folder is copied or removed.
if (flag === "--local") for (const person of ["Jordan", "Casey"]) for (const name of selected)
  rmSync(join(out, "samples", person, name + ".jpg"), {force:true});
let html = readFileSync("src/desk/chat/ui/index.html", "utf8").replace("KIT_EDITION", festivalEdition);
if (flag === "--production") html = html.replace('<option value="custom">Custom provider</option>', "");
const expanded = flag === "--production" ? process.env.PLJ_FEED_EDITION === "festival"
  : flag === "--local" && process.env.PLJ_EXPANDED === "1";
if (expanded) html = html.replace('<html lang="en">', '<html lang="en" data-feed="expanded">');
if (kitDir) html = html.replace('id="reference-kit" hidden', 'id="reference-kit"')
  .replace('id="kit-resources" hidden', 'id="kit-resources"')
  .replace('id="kit-unavailable"', 'id="kit-unavailable" hidden');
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
  if (name !== "DESK") continue;
  // The JSON is read again after tsc. Catch concurrent edits here, before
  // a visitor gets a screen whose built-in Intake rejects its own network.
  const definition = files["desk.network.json"];
  if (definition.tools[0].instructions !== INTAKE_INSTRUCTIONS ||
      JSON.stringify(definition.metadata.operations.Intake) !== JSON.stringify(INTAKE_OPERATIONS))
    throw Error("INTAKE_CHANGED_DURING_BUILD");
  for (const [file, data] of Object.entries(files)) writeFileSync(out + "/" + file, JSON.stringify(data));
}
writeFileSync(out + "/site-config.js", "export const sites = " + JSON.stringify(sites) +
  ";\nexport const standalone = " + !flag + ";\nexport const localModels = " + JSON.stringify(flag === "--production" ? [] : localModels) + ";\n");
console.log("Built", out);
