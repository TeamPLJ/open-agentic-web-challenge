/**
 * Copies the OCR engine and its English data into the build, so the desk loads them
 * from its own origin. Usage: node scripts/build-ocr.ts [folder, default dist/ocr]
 */
import { copyFileSync, mkdirSync, statSync, writeFileSync, rmSync } from "node:fs";
import { ocrNotices } from "./deploy-notices.mjs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const packageFolder = (name: string) => dirname(require.resolve(`${name}/package.json`));

// The LSTM builds of the core. The engine picks one by what the browser's WASM supports.
const cores = ["", "-simd", "-relaxedsimd"].map((simd) => `tesseract-core${simd}-lstm.wasm.js`);

const files = [
  join(packageFolder("tesseract.js"), "dist/tesseract.esm.min.js"),
  join(packageFolder("tesseract.js"), "dist/tesseract.min.js.LICENSE.txt"),
  join(packageFolder("tesseract.js"), "dist/worker.min.js"),
  join(packageFolder("tesseract.js"), "dist/worker.min.js.LICENSE.txt"),
  ...cores.map((name) => join(packageFolder("tesseract.js-core"), name)),
  join(packageFolder("@tesseract.js-data/eng"), "4.0.0_best_int/eng.traineddata.gz"),
];

const folder = process.argv[2] ?? "dist/ocr";
mkdirSync(folder, { recursive: true });
for (const file of files) {
  copyFileSync(file, join(folder, basename(file)));
  console.log(`${String(statSync(file).size).padStart(9)}  ${basename(file)}`);
}

// Offline builds may use the same reviewed credits as a release. Never reuse
// a previous build's notices when the operator did not supply an input.
const notice = join(folder,"THIRD_PARTY_NOTICES.txt");
if (process.env.PLJ_NOTICE_DIR) writeFileSync(notice,ocrNotices(process.env.PLJ_NOTICE_DIR));
else rmSync(notice,{force:true});
