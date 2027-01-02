import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { digest, files as classic, mediaFor } from "../src/platform/compare/manifest.ts";
import { festival, scheduled, festivalEdition } from "../src/platform/fixtures/festival.ts";
import { platformPolicy } from "../src/platform/worker/transport.ts";
import { localModels } from "../src/site-config.ts";
import { models, partSize, wireSize, wireVersion } from "../src/desk/investigation/model-versions.ts";
import { verifyWireParts } from "./build-models.ts";
import { verifyNotices } from "./deploy-notices.mjs";
import { names, publicFiles, workers } from "./sites.ts";

export const text = path => readFileSync(path, "utf8");
export const sha = path => digest(readFileSync(path));

export { platformPolicy };

export function deskPolicy(html, development = false) {
  const loopback = development ? localModels.map(base => " " + base + "/chat/completions").join("") : "";
  const imports = html.match(/<script type="importmap">([^<]+)<\/script>/)?.[1];
  if (!imports) throw Error("MISSING_IMPORT_MAP");
  const hash = createHash("sha256").update(imports).digest("base64");
  return {
    // Keep the site connection popups. Supported browsers can also use
    // shared memory in the on-device inference worker.
    "Cross-Origin-Opener-Policy":"same-origin-allow-popups",
    "Document-Isolation-Policy":"isolate-and-require-corp",
    "Content-Security-Policy":"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; " +
      "form-action 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; connect-src 'self' https:" + loopback + "; " +
      "worker-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'sha256-" + hash + "'",
  };
}

export function headers(name, sites, folder) {
  const desk = name === "DESK";
  const policy = desk ? deskPolicy(text(join(folder,"index.html"))) : platformPolicy(sites[name].origin);
  return [
    "/*", "  Referrer-Policy: no-referrer", "  X-Content-Type-Options: nosniff",
    ...Object.entries(policy).map(([key,value]) => "  " + key + ": " + value),
    ...["/", "/index.html"].flatMap(path => [path,"  Cache-Control: no-cache"]),
    ...["/agent-manifest.json", "/" + name.toLowerCase() + ".network.json"].flatMap(path =>
      [path, "  Access-Control-Allow-Origin: *","  Cache-Control: no-cache"]),
    ...(desk ? ["/models/*","  Cache-Control: public, max-age=31536000, immutable"] : []), "",
  ].join("\n");
}

export function configuration(name, sites, end, visible, edition = "classic") {
  if (edition !== "classic" && edition !== "festival") throw Error("INVALID_FEED_EDITION");
  const common = { name:workers[name], compatibility_date:"2026-01-15", workers_dev:true, preview_urls:false };
  const assets = {directory:"./public", not_found_handling:"none"};
  if (name === "DESK") return {...common, assets};
  if (!visible.length || visible.some(file => !/^[a-z][a-z.-]*\.(?:css|mjs|json)$/.test(file)))
    throw Error("INVALID_PUBLIC_ROUTE");
  return {
    ...common, main:"./worker.mjs", no_bundle:true, find_additional_modules:false,
    compatibility_flags:["nodejs_compat"],
    secrets:{required:["SPACE_SECRET"]},
    vars:{FEED_EDITION:edition, SITE:name, SITE_ORIGIN:sites[name].origin, DESK_ORIGIN:sites.DESK.origin, DEMO_END_AT:end},
    assets:{...assets, binding:"ASSETS", run_worker_first:["/*","!/", ...visible.sort().map(f => "!/" + f)]},
    durable_objects:{bindings:[{name:"SPACES",class_name:"PlatformSpace"}]},
    migrations:[{tag:"v1",new_sqlite_classes:["PlatformSpace"]}],
  };
}

// An exact match also rejects unexpected routes, extra bindings, build commands,
// embedded secrets and any attempt to change the module or assets directory.
export function verifyConfig(config, name, sites, end, visible, edition = "classic") {
  if (!isDeepStrictEqual(config, configuration(name, sites, end, visible, edition))) throw Error("CONFIG_DRIFT " + name);
}

function inventory(dir) {
  const entries = [];
  function visit(base) {
    const path = join(dir, base);
    if (!lstatSync(path).isDirectory() || realpathSync(path) !== resolve(path)) throw Error("UNSAFE_DIRECTORY");
    for (const file of readdirSync(path).sort()) {
      const key = base + file;
      const target = join(dir,key);
      const stat = lstatSync(target);
      // Wrangler creates a local .wrangler/tmp sibling of the module. It
      // isn't a deploy input. Never skip hidden entries under public/.
      if (!base && file === ".wrangler" && stat.isDirectory()) continue;
      if (file.startsWith(".") || !/^[a-zA-Z0-9_.-]+$/.test(file)) throw Error("UNSAFE_FILE_NAME");
      if (stat.isDirectory()) {
        visit(key + "/");
        continue;
      }
      if (!stat.isFile() || stat.nlink !== 1 || stat.size === 0 || stat.size > 25*1024*1024 ||
          /(?:\.test\.|\.pem$|\.key$|\.map$|runtime\/(public\/index|network\/site)\.mjs)/.test(key))
        throw Error("UNSAFE_STATIC_FILE " + key);
      if (/\.(?:json|html|m?js|css)$/.test(key) &&
          /https?:\/\/(?:localhost|127\.0\.0\.1|[a-z0-9.-]+\.(?:example|test))\b|BEGIN (?:[A-Z]+ )?PRIVATE KEY/i.test(text(target)))
        throw Error("UNSAFE_STATIC_CONTENT " + key);
      entries.push({path:key, bytes:stat.size, sha256:sha(target)});
    }
  }
  visit("");
  return entries;
}

export function verifyModelFiles(files, versions, dir) {
  const entries = new Map();
  for (const file of files) {
    const {path} = file;
    if (!path.startsWith("public/models/") && !/\.(bin|onnx)$/i.test(path)) continue;
    if (entries.has(path)) throw Error("MODEL_INVENTORY_MISMATCH");
    entries.set(path, file);
  }
  function readModelFile(name,{bytes,sha256}) {
    const path = "public/models/" + name;
    const entry = entries.get(path);
    if (!entry) throw Error("INCOMPLETE_MODEL_INVENTORY");
    if (bytes !== entry.bytes || sha256 !== entry.sha256) throw Error("MODEL_INVENTORY_MISMATCH");
    entries.delete(path);
    return readFileSync(join(dir,path));
  }
  if (versions) {
    verifyWireParts(versions, readModelFile);
    // Existing tabs use the original URLs. Accept only the same parts
    // that the verified v2 packets reconstruct.
    for (const {id,parts,size} of Object.values(versions)) {
      for (const [i,sha256] of parts.entries()) {
        const bytes = Math.min(partSize,size-i*partSize);
        const original = readModelFile(id+"/"+i+".bin",{bytes,sha256});
        if (original.length !== bytes || digest(original) !== sha256) throw Error("MODEL_PART_MISMATCH");
      }
    }
  }
  if (entries.size) throw Error("MODEL_INVENTORY_MISMATCH");
}

export function inspectSite(dir, name, sites, end, versions, visible, edition = "classic", notices = true) {
  const files = inventory(dir);
  const desk = name === "DESK";
  const folder = join(dir, "public");
  const top = files.filter(f => !f.path.startsWith("public/")).map(f => f.path);
  if (!isDeepStrictEqual(top, desk ? ["wrangler.json"] : ["worker.mjs","wrangler.json"]))
    throw Error("UNEXPECTED_UPLOAD_INPUT");
  verifyConfig(JSON.parse(text(join(dir,"wrangler.json"))), name, sites, end, visible, edition);
  verifyModelFiles(files, desk ? versions : undefined, dir);
  const html = desk && text(join(folder,"index.html"));
  if (desk && notices) verifyNotices(files,html);
  if (desk && html.includes('data-feed="expanded"') !== (edition === "festival"))
    throw Error("DESK_EDITION_DRIFT");
  if (text(join(folder,"_headers")) !== headers(name, sites, folder)) throw Error("HEADERS_DRIFT");
  if (desk && (!html.includes('datetime="' + new Date(end).toISOString() + '"') ||
      text(join(folder,"site-config.js")) !== "export const sites = " + JSON.stringify(sites) +
        ";\nexport const standalone = false;\nexport const localModels = [];\n")) throw Error("DESK_CONFIG_DRIFT");
  for (const [file,value] of Object.entries(publicFiles(name,sites)))
    if (!isDeepStrictEqual(JSON.parse(text(join(folder,file))),value)) throw Error("PUBLIC_FILE_DRIFT");
  return {
    origin:sites[name].origin, worker:workers[name],
    manifest:sha(join(folder,"agent-manifest.json")), definition:sha(join(folder,name.toLowerCase() + ".network.json")),
    files, bytes:files.reduce((total, f) => total + f.bytes, 0),
  };
}

// Classic edition 1. Identify each original JPEG/MP4 by filename and digest.
// New fixtures require a separate review of rights and saved catalog references.
const media = {
  SOCIAL:"0e1de879822903d5f28a12c880af394f8bf3360d25414bf0596945b4d71f936e",
  VIDEO:"cf42492f83ef0800f6d51fc6502b36438b235a6b7e90e6a1e7e02f9c0a652586",
};
export function verifyMediaEdition(inventories, edition = "classic") {
  const prefix = "public/_internal/media/";
  const hashes = {};
  for (const site of ["SOCIAL","VIDEO"]) {
    const expected = new Set(mediaFor(site,edition).flatMap(id =>
      (site === "VIDEO" ? ["jpg","mp4"] : ["jpg"]).map(ext => id + "." + ext)));
    const entries = [];
    hashes[site] = new Map();
    for (const {path,sha256} of inventories[site].files) {
      if (!path.startsWith(prefix)) continue;
      const file = path.slice(prefix.length);
      if (!expected.delete(file)) throw Error("MEDIA_INVENTORY_MISMATCH " + site);
      if (classic.includes(file.split(".")[0])) entries.push([file,sha256]);
      else hashes[site].set(file,sha256);
    }
    if (expected.size) throw Error("MEDIA_INVENTORY_MISMATCH " + site);
    if (digest(JSON.stringify(entries.sort())) !== media[site]) throw Error("MEDIA_EDITION_MISMATCH " + site);
  }
  if (edition === "festival") {
    // The edition binds metadata AND original files. Do not depend solely on
    // the local input check: an asset might have changed during assembly.
    const entries = [...festival,...scheduled].sort((a,b) => Number(a.postId) - Number(b.postId));
    const assets = entries.map(({service,media}) => service === "VIDEO"
      ? [hashes.VIDEO.get(media + ".jpg"),hashes.VIDEO.get(media + ".mp4")]
      : [hashes.SOCIAL.get(media + ".jpg")]);
    if (!festivalEdition.endsWith("-" + digest(JSON.stringify([festival,scheduled,assets])).slice(0,16)))
      throw Error("MEDIA_EDITION_MISMATCH festival");
  }
}

export function inventoryRelease(root, {commit, clean, sites, end, versions, rehearsal, visible, edition, notices}) {
  // Adding transfer metadata must not turn the transport into a source
  // of truth for a different model or a missing original part.
  const originals = Object.fromEntries(Object.entries(versions).map(([name,{wire,...model}]) => [name,model]));
  if (!rehearsal && !isDeepStrictEqual(originals,models)) throw Error("MODEL_VERSION_DRIFT");
  const tools = {node:process.version};
  for (const pkg of ["typescript","sharp","wrangler","esbuild","workerd"])
    tools[pkg] = JSON.parse(text("node_modules/" + pkg + "/package.json")).version;
  const build = {
    commit, clean, edition, mode:rehearsal ? "rehearsal" : "release", end, tools,
    lockfile:sha("package-lock.json"), models:versions, partSize, wireSize, wireVersion, sites:{},
  };
  for (const name of names)
    build.sites[name] = inspectSite(join(root,name.toLowerCase()), name, sites, end, versions, visible[name], edition, !rehearsal || notices);
  verifyMediaEdition(build.sites,edition);
  return {...build, artifact:digest(JSON.stringify(build))};
}
