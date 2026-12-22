/**
 * Compiles the chat screen into JavaScript a browser loads, with the TypeScript
 * already used for type checking. Usage: node scripts/build-chat.ts
 */
import { execFileSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import { createRequire } from "node:module";

const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
execFileSync(process.execPath, [tsc, "-p", "tsconfig.chat.json"], { stdio: "inherit" });
for (const file of ["index.html", "chat.css"]) copyFileSync(`src/desk/chat/ui/${file}`, `dist/desk/${file}`);
console.log("Built dist/desk");
