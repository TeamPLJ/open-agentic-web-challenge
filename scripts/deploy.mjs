// No Cloudflare credentials are required for dry runs. Build from scratch so that
// cached models, local fixtures and unrelated files in dist cannot be published.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { files, digest } from "../src/platform/compare/manifest.ts";
import { models, publicPart } from "../src/desk/investigation/model-versions.ts";
import { defaultEnd } from "../src/platform/worker/routing.ts";
import { checkWorker } from "./check-worker.mjs";
import { names, publicFiles, settings, workers } from "./sites.ts";

const sites = settings("production");
const end = process.env.DEMO_END_AT ?? defaultEnd;
if (!end.endsWith("Z") || !Number.isSafeInteger(Date.parse(end))) throw Error("INVALID_DEMO_END_AT");
const publish = process.argv[2] === "--publish";
if (!publish && process.argv[2] !== "--check") throw Error("MODE_REQUIRED");
const git = (...args) => execFileSync("git", args, {encoding:"utf8"}).trim();
const commit = git("rev-parse", "HEAD");
const node = (...args) => execFileSync(process.execPath, args, {stdio:"inherit"});
const sha = path => createHash("sha256").update(readFileSync(path)).digest("hex");
const text = path => readFileSync(path, "utf8");
const json = (path,data) => writeFileSync(path, JSON.stringify(data,null,2));
function authorized() {
  if (process.env.CI || process.env.PLJ_WORKERS_SUBDOMAIN === "localcheck" || process.env.PLJ_APPROVE_DEPLOY !== commit ||
      git("branch", "--show-current") !== "main" || git("status","--porcelain") ||
      git("rev-parse","HEAD") !== commit ||
      git("ls-remote","--exit-code","https://github.com/TeamPLJ/open-agentic-web-challenge.git","refs/heads/main").split(/\s/)[0] !== commit)
    throw Error("CLEAN_APPROVED_MAIN_REQUIRED");
  const file = process.env.PLJ_RELEASE_RECORD;
  if (!file || !existsSync(file)) throw Error("MISSING_RELEASE_RECORD");
  const record = JSON.parse(text(file));
  if (record.commit !== commit || names.some(n => record.origins?.[n] !== sites[n].origin) ||
      !["local", "visitorIsolation", "realCore", "byok", "rights"].every(k => record[k] === true) ||
      Object.entries(models).some(([k,v]) => record.models?.[k] !== v.id))
    throw Error("UNVERIFIED_RELEASE");
}
if (publish) authorized();
mkdirSync("dist", {recursive:true});
const root = mkdtempSync("dist/release-");
const desk = root + "/desk/public";
node("scripts/build-chat.ts", "--production", desk);
node("scripts/build-ocr.ts", desk + "/ocr");
node("scripts/build-comparison.ts");

function copy(source, target) {
  mkdirSync(dirname(target), {recursive:true});
  copyFileSync(source, target);
}
if (publish) {
  for (const [key, model] of Object.entries(models)) {
    const combined = createHash("sha256");
    let length = 0;
    for (const [i, expected] of model.parts.entries()) {
      const part = publicPart(key, i);
      const target = join(desk, part);
      copy(join("dist/desk", part), target);
      if (sha(target) !== expected) throw Error("MODEL_PART_MISMATCH");
      length += statSync(target).size;
      combined.update(readFileSync(target));
    }
    if (length !== model.size || combined.digest("hex") !== model.id) throw Error("MODEL_MISMATCH");
  }
}

function platform(name, folder) {
  const web = "src/platform/web/";
  for (const file of git("ls-files",web).split("\n").map(path => path.slice(web.length))) {
    if (/^[a-z-]+\.(css|mjs)$/.test(file)) copy(web + file, join(folder,file));
  }
  copy(web + name.toLowerCase() + ".html", join(folder, "index.html"));
  writeFileSync(join(folder, "desk-origin.mjs"), "export const deskOrigin = " + JSON.stringify(sites.DESK.origin) +
    "; export const shareOrigin = " + JSON.stringify(sites[name].origin) + ";\n");
  for (const [file,data] of Object.entries(publicFiles(name, sites))) json(join(folder,file), data);
  const visible = readdirSync(folder).filter(f => f !== "index.html").map(f => "!/" + f);
  for (const key of files) for (const ext of name === "VIDEO" ? ["jpg","mp4"] : ["jpg"])
    copy("src/platform/media/" + key + "." + ext, join(folder,"_internal/media",key + "." + ext));
  const manifest = JSON.parse(text("dist/compare/manifest.json"));
  for (const entry of Object.values(manifest)) {
    if (!/^[a-f0-9]{64}$/.test(entry.id)) throw Error("INVALID_ASSET");
    const file = entry.id + ".jpg";
    const data = readFileSync("dist/compare/" + file);
    if (entry.id !== digest(data) || entry.length !== data.length) throw Error("ASSET_MISMATCH");
    copy("dist/compare/" + file, join(folder,"_internal/compare",file));
  }
  json(join(folder,"_internal/compare/manifest.json"),manifest);
  return {
    main: relative(dirname(folder), "src/platform/worker/index.ts"),
    compatibility_flags:["nodejs_compat"],
    // Each public platform must already have its own persistent SPACE_SECRET
    // Worker secret (at least 32 random bytes, base64 encoded). Do not put
    // its value in vars, build logs or assets. Keep it across redeployments.
    secrets:{required:["SPACE_SECRET"]},
    vars:{SITE:name, SITE_ORIGIN:sites[name].origin, DESK_ORIGIN:sites.DESK.origin, DEMO_END_AT:end},
    assets:{directory:"./public", binding:"ASSETS", not_found_handling:"none",
      run_worker_first:["/*","!/", ...visible]},
    durable_objects:{bindings:[{name:"SPACES",class_name:"PlatformSpace"}]},
    migrations:[{tag:"v1",new_sqlite_classes:["PlatformSpace"]}],
  };
}

const configs = [];
const evidence = {commit, generated:new Date().toISOString(), sites:{}};
for (const name of names) {
  const base = name.toLowerCase();
  const dir = join(root,base);
  const folder = join(dir,"public");
  const config = { name:workers[name], compatibility_date:"2026-01-15", workers_dev:true,
    preview_urls:false, ...(name === "DESK" ? {assets:{directory:"./public", not_found_handling:"none"}}
      : platform(name,folder)) };
  const route = "/" + base + ".network.json";
  writeFileSync(join(folder,"_headers"), [
    "/*", "  Referrer-Policy: no-referrer", "  X-Content-Type-Options: nosniff",
    "  Content-Security-Policy: object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    ...["/", "/index.html"].flatMap(path => [path,"  Cache-Control: no-cache"]),
    ...["/agent-manifest.json", route].flatMap(path => [path, "  Access-Control-Allow-Origin: *","  Cache-Control: no-cache"]),
    ...(name === "DESK" ? ["/models/*","  Cache-Control: public, max-age=31536000, immutable"] : []), "",
  ].join("\n"));
  for (const file of readdirSync(folder, {recursive:true})) {
    const path = join(folder,file);
    const stat = statSync(path);
    if (stat.isDirectory()) continue;
    if (stat.size > 25*1024*1024 || /(?:\.test\.|\.pem$|\.key$|\.map$|runtime\/(public\/index|network\/site)\.mjs)/.test(file))
      throw Error("UNSAFE_STATIC_FILE");
    if (/\.(?:json|html|m?js|css)$/.test(file) && /https?:\/\/(?:localhost|127\.0\.0\.1|[a-z0-9.-]+\.(?:example|test))\b|BEGIN PRIVATE KEY/i.test(text(path)))
      throw Error("UNSAFE_STATIC_CONTENT " + file);
  }
  for (const [file,value] of Object.entries(publicFiles(name,sites)))
    if (JSON.stringify(JSON.parse(text(join(folder,file)))) !== JSON.stringify(value)) throw Error("PUBLIC_FILE_DRIFT");
  const path = join(dir,"wrangler.json");
  json(path,config);
  configs.push(path);
  evidence.sites[name] = {origin:sites[name].origin, manifest:sha(folder+"/agent-manifest.json"), definition:sha(folder+route)};
}

function wrangler(config, dry) {
  const env = dry ? {PATH:process.env.PATH, HOME:process.cwd()+"/"+root} : {...process.env};
  env.WRANGLER_SEND_METRICS = "false";
  execFileSync(process.execPath,["node_modules/wrangler/bin/wrangler.js","deploy","--config",config,
    ...(dry ? ["--dry-run"] : [])],{env,stdio:"inherit"});
  return env;
}
for (const [i, config] of configs.entries()) {
  const env = wrangler(config,true);
  await checkWorker(config,sites[names[i]],sites.DESK.origin,env);
}
json(root + "/build.json",evidence);
console.log("Checked", root, commit, "No upload during checks.");
if (publish) {
  for (const config of [configs[1], configs[2], configs[0]]) {
    authorized();
    wrangler(config,false);
  }
}
