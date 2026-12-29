// Keep the original third-party texts in the operator's release inputs.
// Only reviewed bytes may be copied into the public build.
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { models } from "../src/desk/investigation/model-versions.ts";
import { digest } from "../src/platform/compare/manifest.ts";

const approved = {
  "model-notices.txt":"a018935b23eb14b7b090895fa55ce349455b01e3d7108f84aaf45bb73fca7a98",
  "ocr-credits.txt":"1a765fc509305b45c817d803415a5d5265f4e8110b46eae93d7803a3b44058a8",
};
const reviewed = new Set([
  "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4", // YuNet
  "a7933ea5330113b01c9b60351d8f4c33003f145d8470ac5f0e52ee2effe25c60", // AuraFace
  "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79", // SFace
  "c3c0732a3113bf29858902431e3fdbf054687e3c6ad621954775797dfc9d656a", // SSCD
]);
const versions = {
  "onnxruntime-web":"1.22.0", "onnxruntime-common":"1.22.0", "tesseract.js":"7.0.0",
  "tesseract.js-core":"7.0.0", "@tesseract.js-data/eng":"1.0.0",
};
const terms = ["tesseract.js-core/LICENSE","idb-keyval/LICENCE","regenerator-runtime/LICENSE",
  "bmp-js/LICENSE","is-url/LICENSE-MIT","zlibjs/LICENSE"];
const read = path => readFileSync(path,"utf8");

export function checkNoticeVersions() {
  const ids = new Set(Object.values(models).map(m => m.id));
  if (ids.size !== reviewed.size || [...ids].some(id => !reviewed.has(id))) throw Error("REVIEW_MODEL_LICENSES");
  for (const [pkg,version] of Object.entries(versions)) {
    if (JSON.parse(read(join("node_modules",pkg,"package.json"))).version !== version)
      throw Error("REVIEW_RUNTIME_LICENSES " + pkg);
  }
}

export function verifyNotices(files, html) {
  const pinned = {
    "model-notices.txt": approved["model-notices.txt"],
    "ocr/THIRD_PARTY_NOTICES.txt":"997ee61f345b485140f3dee64befabb0f72b498e16f4e186bd9532ce46afc6bc",
    "ocr/worker.min.js.LICENSE.txt":"45f54171aeaa1d10c0c1a66f374b7bba1f02472b1487fbe892eec04f840002ac",
  };
  for (const [name,hash] of Object.entries(pinned)) {
    if (!files.some(file => file.path === "public/" + name && file.sha256 === hash))
      throw Error("NOTICE_DRIFT " + name);
    if (!name.endsWith(".LICENSE.txt")) {
      const links = html.matchAll(/<a\s+href="([^"]+)"[^>]*>([^<]+)<\/a>/g);
      if (![...links].some(([,href,label]) => href === "/" + name && label.trim()))
        throw Error("MISSING_NOTICE_LINK " + name);
    }
  }
}

function approvedText(source,file) {
  if (!source || !lstatSync(source,{throwIfNoEntry:false})?.isDirectory() ||
      !relative(realpathSync("."),realpathSync(source)).startsWith(".." + sep)) throw Error("EXTERNAL_NOTICE_DIR_REQUIRED");
  const path = join(source,file);
  if (!lstatSync(path,{throwIfNoEntry:false})?.isFile()) throw Error("MISSING_NOTICE " + file);
  const bytes = readFileSync(path);
  if (digest(bytes) !== approved[file]) throw Error("UNREVIEWED_NOTICE " + file);
  return bytes;
}

// The prebuilt worker also contains native code without a standalone npm
// license. Keep the full operator-provided credits bound to the OCR build.
export function ocrNotices(source) {
  const credits = approvedText(source,"ocr-credits.txt");
  return [
    "Third-party notices for browser text recognition",
    "Tesseract.js, Tesseract.js Core, Tesseract, wasm-feature-detect and the naptha/tessdata language data",
    "https://github.com/naptha/tessdata (4.0.0_best_int)",
    ...terms.map(file => file.split("/")[0] + "\n" + read(join("node_modules",file)).trim()),
    credits.toString("utf8").trim(),
  ].join("\n\n") + "\n";
}

export function installNotices(desk, source, folder = join(desk,"ocr")) {
  checkNoticeVersions();
  const model = approvedText(source,"model-notices.txt");
  const ocr = ocrNotices(source);
  const page = join(desk,"index.html");
  const html = read(page);
  if (!html.includes("</main>")) throw Error("MISSING_NOTICE_LINK_TARGET");
  writeFileSync(join(desk,"model-notices.txt"), model);
  mkdirSync(folder,{recursive:true});
  writeFileSync(join(folder,"THIRD_PARTY_NOTICES.txt"), ocr);
  writeFileSync(join(folder,"worker.min.js.LICENSE.txt"), read("node_modules/tesseract.js/dist/worker.min.js.LICENSE.txt"));
  writeFileSync(page, html.replace("</main>", '<footer><a href="/model-notices.txt">Model and runtime notices</a> · ' +
    '<a href="/ocr/THIRD_PARTY_NOTICES.txt">Text recognition notices</a></footer>\n  </main>'));
}
