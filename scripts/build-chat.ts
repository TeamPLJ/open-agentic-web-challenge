/**
 * Compiles the chat screen into JavaScript a browser loads, with the TypeScript
 * already used for type checking. Usage: node scripts/build-chat.ts
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

import { names, publicFiles, settings } from "./sites.ts";

const flag = process.argv[2];
if (flag && flag !== "--local" && flag !== "--production") throw Error("INVALID_BUILD_MODE");
const sites = settings(flag === "--local" ? "local" : flag === "--production" ? "production" : "standalone");
const out = flag === "--production" ? process.argv[3] : flag ? "dist/local/desk" : "dist/desk";
if (!out || flag === "--production" && !/^dist\/release-[a-zA-Z0-9]+\/desk\/public$/.test(out))
  throw Error("INVALID_BUILD_DIRECTORY");
const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
execFileSync(process.execPath, [tsc, "-p", "tsconfig.chat.json", "--removeComments", "--outDir", out], { stdio: "inherit" });
for (const file of ["index.html", "chat.css"]) copyFileSync(`src/desk/chat/ui/${file}`, out + "/" + file);
// Use the package's browser implementation with a module-local export object.
const resolve = createRequire(import.meta.url).resolve;
const codec = ["decoder", "encoder"].map(name =>
  readFileSync(resolve("jpeg-js/lib/" + name + ".js"), "utf8"));
const license = readFileSync(resolve("jpeg-js/LICENSE"), "utf8");
writeFileSync(out + "/jpeg.js", ["/*\n" + license + "\n*/", "const window = {};",
  ...codec.map(source => "{\n" + source + "\n}"), "export const {encode,decode} = window['jpeg-js'];"].join("\n"));
for (const name of names) {
  const files = publicFiles(name, sites);
  if (name === "DESK") for (const [file, data] of Object.entries(files))
    writeFileSync(out + "/" + file, JSON.stringify(data));
}
writeFileSync(out + "/site-config.js", "export const sites = " + JSON.stringify(sites) +
  ";\nexport const standalone = " + !flag + ";\n");
console.log("Built", out);
