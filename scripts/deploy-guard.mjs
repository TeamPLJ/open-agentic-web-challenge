import { isDeepStrictEqual } from "node:util";
import { randomBytes } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { models } from "../src/desk/investigation/model-versions.ts";
import { defaultEnd, parseEnd } from "../src/platform/worker/routing.ts";
import { digest } from "../src/platform/compare/manifest.ts";
import { names, settings, workers } from "./sites.ts";

export { parseEnd };

export const order = ["SOCIAL", "VIDEO", "DESK"];
const versionId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

// Keep dry runs and local probes in the scratch home. Only the authorized
// Wrangler process needs the operator's OAuth location and network settings.
export function publishEnvironment(base, shell, accountId) {
  const env = {...base, CLOUDFLARE_ACCOUNT_ID:accountId};
  for (const key of ["HOME","XDG_CONFIG_HOME","NODE_EXTRA_CA_CERTS","SSL_CERT_FILE","SSL_CERT_DIR"]) {
    if (shell[key]) env[key] = resolve(shell[key]);
  }
  for (const key of ["HTTP_PROXY","HTTPS_PROXY","NO_PROXY","http_proxy","https_proxy","no_proxy"]) {
    if (shell[key]) env[key] = shell[key];
  }
  return env;
}

export function options(args, env) {
  const publish = args[0] === "--publish";
  if (args.length !== 1 || (!publish && args[0] !== "--check")) throw Error("MODE_REQUIRED");
  const sites = settings("production", env.PLJ_WORKERS_SUBDOMAIN);
  const rehearsal = env.PLJ_WORKERS_SUBDOMAIN === "localcheck";
  if (publish && rehearsal) throw Error("REHEARSAL_NOT_PUBLISHABLE");
  const end = env.DEMO_END_AT ?? (rehearsal ? defaultEnd : "");
  if (parseEnd(end) <= Date.now()) throw Error("EXPIRED_DEMO");
  const edition = env.PLJ_FEED_EDITION ?? "classic";
  if (!["classic","festival"].includes(edition)) throw Error("INVALID_FEED_EDITION");
  return {publish, sites, rehearsal, end, edition};
}

export function readRecord(file, project) {
  if (!file || !lstatSync(file,{throwIfNoEntry:false})?.isFile() || lstatSync(file).nlink !== 1 ||
      !relative(realpathSync(project), realpathSync(file)).startsWith(".." + sep))
    throw Error("EXTERNAL_RELEASE_RECORD_REQUIRED");
  try { return JSON.parse(readFileSync(file,"utf8")); }
  catch { throw Error("INVALID_RELEASE_RECORD"); }
}

export function checkRecovery(plan) {
  if (isDeepStrictEqual(plan,{kind:"first",blockReady:true})) return;
  if (plan?.kind !== "redeploy" || plan.blockReady !== true || plan.dataCompatible !== true ||
      plan.bindingsUnchanged !== true || plan.schema !== 1 ||
      typeof plan.previousArtifact !== "string" || !/^[a-f0-9]{64}$/.test(plan.previousArtifact) ||
      names.some(n => typeof plan.versions?.[n] !== "string" || !versionId.test(plan.versions[n])) ||
      new Set(names.map(n => plan.versions[n].toLowerCase())).size !== names.length)
    throw Error("UNSAFE_RECOVERY_PLAN");
}

// Wrangler 4.177.0 assumes an existing Worker for --dry-run. Require an
// explicit "no such Worker" for the approved account and site on first deploy.
export function requireAbsent(account, site, result) {
  const path = "/accounts/" + account + "/workers/scripts/" + workers[site] + "/deployments";
  const message = String(result.stderr).replace(/\x1b\[[0-9;]*m/g, "");
  if (!names.includes(site) || result.error || result.status !== 1 ||
      !message.includes("(" + path + ")") || !message.includes("[code: 10007]"))
    throw Error("CANNOT_CONFIRM_NEW_WORKER " + site);
}

// No secret in the command line, environment, release tree or approval record.
// Use one fresh pair for a first rollout. Existing Workers inherit their keys.
export function publication(plan, confirmAbsent, generate = randomBytes) {
  checkRecovery(plan);
  const values = new Map();
  if (plan.kind === "first") {
    // A collision on the last site must stop even the first upload.
    for (const site of order) confirmAbsent(site);
    for (const site of ["SOCIAL","VIDEO"]) {
      const bytes = generate(32);
      if (!Buffer.isBuffer(bytes) || bytes.length !== 32) throw Error("INVALID_SPACE_SECRET");
      values.set(site, bytes.toString("base64"));
    }
    if (values.get("SOCIAL") === values.get("VIDEO")) throw Error("DUPLICATE_SPACE_SECRET");
  }
  return (site, file) => {
    if (!names.includes(site) || JSON.parse(readFileSync(file,"utf8")).name !== workers[site])
      throw Error("WRONG_UPLOAD_TARGET");
    const args = ["deploy","--strict","--config",resolve(file)];
    if (!values.has(site)) return {args, io:{stdio:["ignore","inherit","inherit"]}};
    args.push("--secrets-file","/dev/stdin");
    return {args, io:{stdio:["pipe","inherit","inherit"],
      input:JSON.stringify({SPACE_SECRET:values.get(site)})}};
  };
}

// A dormant object's alarm cannot be moved by changing the Worker environment.
// Pin the approved prior inventory, even when the new approval and build agree
// with one another. These fields are appended after inventoryRelease hashes it.
function checkCutoff(file, {recovery:plan, end, origins}) {
  if (plan.kind === "first") {
    if (file !== undefined) throw Error("UNEXPECTED_PREVIOUS_BUILD");
    return;
  }
  const {artifact, generated, recovery, localWorkers, ...build} = readRecord(file,process.cwd()) ?? {};
  if (artifact !== plan.previousArtifact || digest(JSON.stringify(build)) !== artifact ||
      build.mode !== "release" || build.clean !== true || localWorkers !== true ||
      names.some(n => build.sites?.[n]?.origin !== origins[n] || build.sites[n].worker !== workers[n]))
    throw Error("UNVERIFIED_PREVIOUS_BUILD");
  if (build.end !== end) throw Error("DEMO_END_CHANGED");
}

// A rehearsal can start from a dirty tree, but can never acquire a clean
// record or a different commit between assembly and the last local probe.
export function verifySource({commit,clean}, git) {
  if (git("rev-parse","HEAD") !== commit || !git("status","--porcelain") !== clean)
    throw Error("SOURCE_CHANGED_DURING_CHECK");
}

export function checkRecord(record, {commit, sites, end, rehearsal}, artifact) {
  if (rehearsal || parseEnd(end) <= Date.now() || record?.commit !== commit || record.end !== end ||
      typeof record.artifact !== "string" || !/^[a-f0-9]{64}$/.test(record.artifact) || (artifact !== undefined && record.artifact !== artifact) ||
      names.some(n => record.origins?.[n] !== sites[n].origin) ||
      !["local","visitorIsolation","realCore","byok","rights","distinctSpaceSecrets"].every(k => record[k] === true) ||
      Object.entries(models).some(([k,v]) => record.models?.[k] !== v.id))
    throw Error("UNVERIFIED_RELEASE");
  checkRecovery(record.recovery);
}

// No remote command is reachable from a check. For a real release check the
// local record before any remote read, and repeat it before every upload.
export function authorize(env, candidate, git, artifact, previous) {
  const {commit, publish, rehearsal} = candidate;
  if (!publish || rehearsal || env.CI || env.PLJ_WORKERS_SUBDOMAIN === "localcheck" ||
      env.PLJ_APPROVE_DEPLOY !== commit || git("branch","--show-current") !== "main" ||
      git("status","--porcelain") || git("rev-parse","HEAD") !== commit)
    throw Error("CLEAN_APPROVED_MAIN_REQUIRED");
  const record = readRecord(env.PLJ_RELEASE_RECORD, process.cwd());
  checkRecord(record, candidate, artifact);
  if (typeof env.CLOUDFLARE_ACCOUNT_ID !== "string" || !/^[a-f0-9]{32}$/.test(env.CLOUDFLARE_ACCOUNT_ID) || record.accountId !== env.CLOUDFLARE_ACCOUNT_ID)
    throw Error("UNVERIFIED_ACCOUNT");
  if (previous && !isDeepStrictEqual(record, previous)) throw Error("RELEASE_RECORD_CHANGED");
  checkCutoff(env.PLJ_PREVIOUS_BUILD,record);
  if (artifact !== undefined && git("ls-remote","--exit-code",
      "https://github.com/TeamPLJ/open-agentic-web-challenge.git","refs/heads/main").split(/\s/)[0] !== commit)
    throw Error("REMOTE_MAIN_CHANGED");
  return record;
}

// A CLI failure may arrive after Cloudflare accepted the last write. Include
// that site in the stop list. The operator must inspect actual versions before
// doing any remote recovery. This code never performs a remote rollback.
export function rollout(plan, before, deploy, stop) {
  checkRecovery(plan);
  const attempted = [];
  try {
    for (const name of order) {
      before(name);
      attempted.push(name);
      deploy(name);
    }
  } catch (error) {
    const actions = attempted.reverse().map(name => plan.kind === "first"
      ? {name, action:"block"} : {name, action:"verify-and-rollback", version:plan.versions[name]});
    stop(actions);
    throw error;
  }
}

// Exercise the same stop path after each potentially successful upload, with
// no Wrangler or Git callback. Simulate a closed route or a return to v1.
export function rehearseRecovery() {
  const versions = Object.fromEntries(order.map((name,i) => [name, "00000000-0000-4000-a000-00000000000" + i]));
  const scenarios = [];
  for (const kind of ["first","redeploy"]) {
    const plan = kind === "first" ? {kind, blockReady:true}
      : {kind, blockReady:true, dataCompatible:true, bindingsUnchanged:true, schema:1, versions,
          previousArtifact:"0".repeat(64)};
    for (const failure of [null,...order]) {
      const baseline = Object.fromEntries(order.map(n => [n, kind === "first" ? "closed" : versions[n]]));
      const state = {...baseline}, writes = [], recovery = [];
      const injected = Error("INJECTED_STOP");
      try {
        rollout(plan, () => {}, name => {
          writes.push(name);
          state[name] = "candidate";
          if (name === failure) throw injected;
        }, actions => {
          for (const {name, action, version} of actions) {
            recovery.push(name);
            state[name] = action === "block" ? "closed" : version;
          }
        });
      } catch (error) { if (error !== injected) throw error; }
      const intended = failure ? order.slice(0, order.indexOf(failure)+1) : order;
      if (!isDeepStrictEqual(writes,intended) || !isDeepStrictEqual(recovery, failure ? [...intended].reverse() : []) ||
          (failure ? !isDeepStrictEqual(state,baseline) : order.some(n => state[n] !== "candidate")))
        throw Error("RECOVERY_REHEARSAL_FAILED");
      scenarios.push({kind, failure, writes, recovery});
    }
  }
  return scenarios;
}
