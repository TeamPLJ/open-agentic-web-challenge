// --check never authorizes a remote read or write. Always assemble in a new
// directory. Neither an old build.json nor a caller-supplied bundle is input.
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  renameSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, dirname, resolve } from "node:path";
import { files, digest, mediaFor } from "../src/platform/compare/manifest.ts";
import { pathToFileURL } from "node:url";
import { assembleReleaseModels } from "./build-models.ts";
import { buildImages } from "./build-comparison.ts";
import { checkRiley } from "./riley-media.mjs";
import { installNotices } from "./deploy-notices.mjs";
import { checkWorker } from "./check-worker.mjs";
import { names, publicFiles } from "./sites.ts";
import { configuration, headers, inventoryRelease, text } from "./deploy-files.mjs";
import { authorize, checkRecord, options, parseEnd, publication, publishEnvironment, rehearseRecovery, requireAbsent, rollout, verifySource } from "./deploy-guard.mjs";

const git = (...args) => execFileSync("git", args, {encoding:"utf8"}).trim();
const node = (...args) => execFileSync(process.execPath, args, {stdio:"inherit"});
const json = (path,data) => writeFileSync(path, JSON.stringify(data,null,2) + "\n");
const candidate = {...options(process.argv.slice(2),process.env), commit:git("rev-parse","HEAD"),
  clean:!git("status","--porcelain"), visible:{}};
const {publish, sites, rehearsal, end, commit, edition} = candidate;
candidate.notices = !rehearsal || !!process.env.PLJ_NOTICE_DIR;
if (edition === "festival") {
  if (!process.env.PLJ_MEDIA_DIR || !process.env.PLJ_SAMPLES_DIR) throw Error("FESTIVAL_INPUTS_REQUIRED");
  const pending = checkRiley(rehearsal);
  if (pending.length) console.log("Local only. Pending media slots:",pending);
}
const record = publish ? authorize(process.env,candidate,git) : undefined;
mkdirSync("dist", {recursive:true});
if (realpathSync("dist") !== resolve("dist")) throw Error("UNSAFE_DIST");
const stage = mkdtempSync("dist/release-");
const root = rehearsal ? mkdtempSync("dist/rehearsal-") : stage;
const desk = root + "/desk/public";
const scratch = mkdtempSync(join(realpathSync(root), "local-"));
const wrangler = resolve("node_modules/wrangler/bin/wrangler.js");
const env = {
  PATH:process.env.PATH, HOME:scratch, TMPDIR:scratch, WRANGLER_SEND_METRICS:"false",
  WRANGLER_WRITE_LOGS:"false", WRANGLER_HIDE_BANNER:"true", CLOUDFLARE_CF_FETCH_ENABLED:"false",
  CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:"false", WRANGLER_NO_SKILLS_UPDATE_PROMPTS:"true",
};
const configs = {};
let assembled = false;

function dryRun(config, ...extra) {
  execFileSync(process.execPath,[wrangler,"deploy","--dry-run","--config",resolve(config),...extra],
    {env,cwd:scratch,stdio:"inherit"});
}

function copy(source, target) {
  if (!lstatSync(source).isFile() || realpathSync(source) !== resolve(source)) throw Error("UNSAFE_SOURCE");
  mkdirSync(dirname(target), {recursive:true});
  copyFileSync(source, target);
}

async function platform(name, folder) {
  const web = "src/platform/web/";
  for (const file of git("ls-files",web).split("\n").map(path => path.slice(web.length))) {
    if (/^[a-z-]+\.(css|mjs)$/.test(file)) copy(web + file, join(folder,file));
  }
  copy(web + name.toLowerCase() + ".html", join(folder, "index.html"));
  writeFileSync(join(folder, "desk-origin.mjs"), "export const deskOrigin = " + JSON.stringify(sites.DESK.origin) +
    "; export const shareOrigin = " + JSON.stringify(sites[name].origin) + ";\n");
  for (const [file,data] of Object.entries(publicFiles(name, sites))) json(join(folder,file), data);
  const visible = readdirSync(folder).filter(f => f !== "index.html");
  const keys = mediaFor(name,edition);
  const source = join(folder,"_internal/media");
  const output = join(folder,"_internal/compare");
  for (const key of keys) for (const ext of name === "VIDEO" ? ["jpg","mp4"] : ["jpg"]) {
    const home = files.includes(key) ? "src/platform/media" : process.env.PLJ_MEDIA_DIR;
    copy(join(home,key + "." + ext), join(source,key + "." + ext));
  }
  const manifest = await buildImages(keys,pathToFileURL(resolve(source) + "/"),pathToFileURL(resolve(output) + "/"));
  const expected = keys.flatMap(key => [key + ".SMALL", key + ".DETAIL"]);
  if (Object.keys(manifest).length !== keys.length * 2) throw Error("INVALID_COMPARISON_LIST");
  for (const key of expected) {
    const entry = manifest[key];
    if (!/^[a-f0-9]{64}$/.test(entry?.id)) throw Error("INVALID_ASSET");
    const file = entry.id + ".jpg";
    const data = readFileSync(join(output,file));
    if (entry.id !== digest(data) || entry.length !== data.length) throw Error("ASSET_MISMATCH");
  }
  json(join(folder,"_internal/compare/manifest.json"),Object.fromEntries(expected.map(k => [k, manifest[k]])));
  return visible;
}

// Bundle once. Both workerd and deploy receive the exact same checked module
// with no second build step and no source tree or map in the upload inputs.
function bundle(dir, config) {
  const build = join(scratch, "wrangler.json");
  const out = join(scratch, "bundle");
  json(build, {name:config.name, compatibility_flags:config.compatibility_flags,
    compatibility_date:config.compatibility_date, main:relative(scratch,"src/platform/worker/index.ts")});
  dryRun(build, "--outdir", out);
  if (readdirSync(out).some(f => !["README.md","index.js","index.js.map"].includes(f)))
    throw Error("UNEXPECTED_WORKER_MODULE");
  const code = text(join(out,"index.js")).replace(/^\/\/# sourceMappingURL=.*$/gm,"");
  if (!code.includes("PlatformSpace") || code.includes(scratch)) throw Error("INVALID_WORKER_BUNDLE");
  writeFileSync(join(dir,"worker.mjs"),code);
  rmSync(out,{recursive:true});
}

async function assemble() {
  node("scripts/build-chat.ts","--production",stage + "/desk/public");
  if (rehearsal) {
    renameSync(stage + "/desk",root + "/desk");
    const { rehearsalModels } = await import("./deploy-rehearsal.mjs");
    candidate.versions = rehearsalModels(root);
  } else {
    candidate.versions = assembleReleaseModels(desk);
  }
  node("scripts/build-ocr.ts",desk + "/ocr");
  if (candidate.notices) installNotices(desk,process.env.PLJ_NOTICE_DIR);
  for (const name of names) {
    const dir = join(root,name.toLowerCase());
    const folder = join(dir,"public");
    const visible = name === "DESK" ? [] : await platform(name,folder);
    candidate.visible[name] = visible;
    const config = configuration(name,sites,end,visible,edition);
    writeFileSync(join(folder,"_headers"), headers(name,sites,folder));
    if (name !== "DESK") bundle(dir,config);
    configs[name] = join(dir,"wrangler.json");
    json(configs[name],config);
  }
}

async function check() {
  await assemble();
  const build = inventoryRelease(root,candidate);
  if (publish) checkRecord(record,candidate,build.artifact);
  const stable = () => {
    if (inventoryRelease(root,candidate).artifact !== build.artifact) throw Error("UPLOAD_INPUT_CHANGED");
    if (parseEnd(end) <= Date.now()) throw Error("EXPIRED_DEMO");
    verifySource(candidate, git);
  };
  for (const name of names) dryRun(configs[name]);
  stable();
  const evidence = {...build, generated:new Date().toISOString(), recovery:rehearseRecovery(), localWorkers:false};
  const file = join(root, "build.json");
  json(file,evidence);
  assembled = true;
  console.log("Assembled",build.mode,root,build.artifact,"No uploads. Local checks pending.");
  for (const name of names)
    await checkWorker(configs[name],sites[name],sites.DESK.origin,env,build.sites[name].files,end,edition,candidate.notices);
  stable();
  json(file,{...evidence,localWorkers:true});
  console.log("Checked", build.mode, root, commit, "No upload during checks.");
  if (!publish) return;

  const target = {cwd:scratch,env:publishEnvironment(env,process.env,record.accountId)};
  const confirmAbsent = name => requireAbsent(record.accountId,name,spawnSync(process.execPath,
    [wrangler,"deployments","list","--config",resolve(configs[name]),"--json"],
    {...target,encoding:"utf8",timeout:30000}));
  if (record.recovery.kind === "first") authorize(process.env,candidate,git,build.artifact,record);
  const prepare = publication(record.recovery,confirmAbsent);
  rollout(record.recovery, name => {
    authorize(process.env,candidate,git,build.artifact,record);
    stable();
    if (name === "DESK") execFileSync(process.execPath,["scripts/check-worker.mjs","--published-photos"],
      {env:{...env,PLJ_WORKERS_SUBDOMAIN:process.env.PLJ_WORKERS_SUBDOMAIN},stdio:"inherit"});
    if (record.recovery.kind === "first") confirmAbsent(name);
  }, name => {
    const {args,io} = prepare(name,configs[name]);
    execFileSync(process.execPath,[wrangler,...args],{...target,...io});
  }, actions => {
    console.error("PUBLICATION STOPPED. Verify actual versions before manual recovery (scripts/B09.md).",actions);
  });
}

try { await check(); }
finally {
  if (stage !== root) rmSync(stage,{recursive:true,force:true});
  rmSync(scratch,{recursive:true,force:true});
  // A failed build or bundle must not leave a partial release candidate.
  // Retain a completed inventory if only the loopback probes failed.
  if (!assembled) {
    rmSync(root,{recursive:true,force:true});
  }
}
