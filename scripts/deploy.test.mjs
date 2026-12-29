import { names, settings, publicFiles, workers } from "./sites.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { digest, files } from "../src/platform/compare/manifest.ts";
import { models } from "../src/desk/investigation/model-versions.ts";
import { installNotices, checkNoticeVersions, verifyNotices } from "./deploy-notices.mjs";
import { configuration, headers, inspectSite, verifyConfig, verifyMediaEdition, verifyModelFiles, deskPolicy, platformPolicy } from "./deploy-files.mjs";
import { authorize, parseEnd, checkRecord, checkRecovery, options, order, publishEnvironment, readRecord, rehearseRecovery, rollout, verifySource } from "./deploy-guard.mjs";

test("a release requires both reviewed external notices and the matching runtime versions", t => {
  checkNoticeVersions();
  const dir = mkdtempSync(join(tmpdir(),"notice-test-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  assert.throws(() => installNotices(dir), /EXTERNAL_NOTICE/);
  assert.throws(() => installNotices(dir,"scripts"), /EXTERNAL_NOTICE/);
  assert.throws(() => installNotices(dir,dir), /MISSING_NOTICE/);
  writeFileSync(join(dir,"model-notices.txt"),"replacement");
  assert.throws(() => installNotices(dir,dir), /UNREVIEWED_NOTICE/);
});

test("the published inventory must bind both linked notices and the worker credit file", () => {
  const entries = [
    {path:"public/model-notices.txt",sha256:"a018935b23eb14b7b090895fa55ce349455b01e3d7108f84aaf45bb73fca7a98"},
    {path:"public/ocr/THIRD_PARTY_NOTICES.txt",sha256:"997ee61f345b485140f3dee64befabb0f72b498e16f4e186bd9532ce46afc6bc"},
    {path:"public/ocr/worker.min.js.LICENSE.txt",sha256:"45f54171aeaa1d10c0c1a66f374b7bba1f02472b1487fbe892eec04f840002ac"},
  ];
  const html = '<a href="/model-notices.txt">Models</a><a href="/ocr/THIRD_PARTY_NOTICES.txt">OCR</a>';
  verifyNotices(entries,html);
  for (const row of entries) {
    assert.throws(() => verifyNotices(entries.filter(item => item !== row),html), /NOTICE_DRIFT/);
    assert.throws(() => verifyNotices(entries.map(item => item === row ? {...row,sha256:digest("bad")} : item),html), /NOTICE_DRIFT/);
  }
  for (const part of ["model-notices","THIRD_PARTY_NOTICES"])
    assert.throws(() => verifyNotices(entries,html.replace(part,"missing")), /MISSING_NOTICE_LINK/);
});

test("a deployment check cannot certify a different commit or changed worktree status", () => {
  let head = "a".repeat(40), status = "";
  const source = {commit:head,clean:true};
  const git = command => command === "rev-parse" ? head : status;
  verifySource(source,git);
  status = " M scripts/deploy.mjs";
  assert.throws(() => verifySource(source,git),/SOURCE_CHANGED/);
  verifySource({...source,clean:false},git);
  status = "";
  assert.throws(() => verifySource({...source,clean:false},git),/SOURCE_CHANGED/);
  head = "b".repeat(40);
  assert.throws(() => verifySource(source,git),/SOURCE_CHANGED/);
});

function temporary(t, prefix = "deployment-test-") {
  mkdirSync("dist",{recursive:true});
  const dir = mkdtempSync("dist/" + prefix);
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  return dir;
}

const env = {PLJ_WORKERS_SUBDOMAIN:"candidate-2", DEMO_END_AT:"2099-01-01T00:00:00Z"};
const release = {...options(["--publish"],env), commit:"1".repeat(40)};
const {sites,end} = release;

test("only the publication CLI inherits the operator's OAuth location, transport and trust settings", () => {
  const sandbox = {HOME:"scratch",PATH:"bin",TMPDIR:"scratch",WRANGLER_SEND_METRICS:"false",
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:"false"};
  const allowed = {HOME:"/testhome",XDG_CONFIG_HOME:"/example",HTTPS_PROXY:"http://proxy.example",
    NO_PROXY:"localhost",NODE_EXTRA_CA_CERTS:"/test.pem",SSL_CERT_FILE:"/ssl.pem"};
  const shell = {...allowed, NODE_OPTIONS:"unwanted",CLOUDFLARE_API_TOKEN:"unused",CF_API_TOKEN:"unused",
    CLOUDFLARE_ACCOUNT_ID:"unverified",SPACE_SECRET:"unused",WRANGLER_SEND_METRICS:"true",EXTRA:"unused"};
  assert.deepEqual(publishEnvironment(sandbox,shell,"verified"),{
    ...sandbox,...allowed,CLOUDFLARE_ACCOUNT_ID:"verified"
  });
  assert.equal(sandbox.HOME,"scratch");
  assert.equal(Object.hasOwn(sandbox,"XDG_CONFIG_HOME"),false);
});

test("check and publish enforce mode, origin label and an explicit, canonical, future UTC cutoff", () => {
  assert.equal(options(["--check"],{PLJ_WORKERS_SUBDOMAIN:"localcheck",DEMO_END_AT:end}).rehearsal,true);
  assert.equal(options(["--check"],env).rehearsal,false);
  assert.throws(() => options(["--publish"],{...env,PLJ_WORKERS_SUBDOMAIN:"localcheck"}),/REHEARSAL/);
  for (const args of [[],["--check","--publish"],["--publish","--fixture"],["--mock"]])
    assert.throws(() => options(args,env),/MODE_REQUIRED/);
  for (const subdomain of ["","https://host","HOST","a.b","workers.dev","test","x-","x".repeat(64)])
    assert.throws(() => options(["--check"],{...env,PLJ_WORKERS_SUBDOMAIN:subdomain}),/SUBDOMAIN/);
  for (const value of [undefined,"2099-02-29T00:00:00Z","2099-01-01","Jan 1 2099 Z",
    "2099-01-01T24:00:00Z","2099-01-01T00:00:00+00:00","2000-01-01T00:00:00Z"])
    assert.throws(() => options(["--check"],{...env,DEMO_END_AT:value}),/DEMO/);
  assert.equal(parseEnd("2096-02-29T01:00:00.500Z"),Date.parse("2096-02-29T01:00:00.500Z"));
});

test("account switch changes generated addresses, definitions and both SPACES configurations", () => {
  const expected = {DESK:"plj-desk", SOCIAL:"plj-weave", VIDEO:"plj-frame"};
  for (const account of ["teamplj","a","other-123"]) {
    const current = settings("production",account);
    const manifest = publicFiles("DESK",current)["agent-manifest.json"];
    assert.deepEqual(manifest.allowed_peers,[current.SOCIAL.origin,current.VIDEO.origin]);
    for (const name of names) {
      assert.equal(current[name].origin,"https://" + expected[name] + "." + account + ".workers.dev");
      const visible = ["agent-manifest.json","site.mjs"];
      const config = configuration(name,current,end,visible);
      assert.equal(config.name,expected[name]);
      verifyConfig(config,name,current,end,visible);
      assert.equal(config.preview_urls,false);
      if (name === "DESK") {
        assert.deepEqual(config.assets,{directory:"./public",not_found_handling:"none"});
        assert.ok(!config.vars && !config.main && !config.secrets);
        continue;
      }
      const definition = publicFiles(name,current)[name.toLowerCase() + ".network.json"];
      assert.equal(definition.tools[0].tools[0].url,current[name].origin + "/mcp");
      assert.deepEqual(config.durable_objects.bindings,[{name:"SPACES",class_name:"PlatformSpace"}]);
      assert.deepEqual(config.migrations,[{tag:"v1",new_sqlite_classes:["PlatformSpace"]}]);
      assert.deepEqual(config.secrets.required,["SPACE_SECRET"]);
      assert.equal(config.vars.DESK_ORIGIN,current.DESK.origin);
      assert.equal(config.vars.SITE_ORIGIN,current[name].origin);
      assert.equal(config.vars.DEMO_END_AT,end);
      assert.equal(config.no_bundle,true);
      for (const change of [
        c => delete c.secrets, c => c.vars.SPACE_SECRET = "embedded", c => c.vars.SITE_ORIGIN = current.DESK.origin,
        c => c.vars.DEMO_END_AT = "bad", c => c.durable_objects.bindings = [], c => c.migrations[0].tag = "v2",
        c => c.assets.run_worker_first.push("!/_internal/*"), c => c.preview_urls = true, c => c.no_bundle = false,
      ]) {
        const modified = structuredClone(config);
        change(modified);
        assert.throws(() => verifyConfig(modified,name,current,end,visible),/CONFIG_DRIFT/);
      }
    }
  }
});

test("classic media edition pins the original files and video posters", () => {
  const sites = {};
  for (const site of ["SOCIAL","VIDEO"]) {
    const paths = files.flatMap(id => (site === "VIDEO" ? ["jpg","mp4"] : ["jpg"]).map(ext => id + "." + ext));
    sites[site] = {files:paths.map(file => ({
      path:"public/_internal/media/" + file, sha256:digest(readFileSync("src/platform/media/" + file))
    }))};
  }
  verifyMediaEdition(sites);
  const modify = update => {
    const copy = structuredClone(sites);
    update(copy);
    assert.throws(() => verifyMediaEdition(copy), /MEDIA_(EDITION|INVENTORY)/);
  };
  modify(x => x.VIDEO.files.pop());
  modify(x => x.SOCIAL.files.push(x.VIDEO.files.at(-1)));
  modify(x => x.VIDEO.files.push(x.VIDEO.files[0]));
  for (const item of [sites.SOCIAL.files.at(-1), sites.VIDEO.files.at(-1),sites.VIDEO.files.at(-2)]) {
    modify(x => {
      const changed = Object.values(x).flatMap(s => s.files).find(f => f.path === item.path);
      changed.sha256 = digest("replacement media");
    });
  }
});

test("inventory covers config, bundled worker, route rules, media and scripts; reject links and stray model bytes", t => {
  const root = temporary(t);
  const folder = join(root,"public");
  const media = join(folder,"_internal/media");
  mkdirSync(media,{recursive:true});
  const put = (path,value) => writeFileSync(join(root,path),value);
  put("worker.mjs","export default {}");
  put("public/index.html","<main>demo</main>");
  put("public/site.mjs","export const value = 1");
  put("public/_internal/media/asset.jpg","image");
  const docs = publicFiles("VIDEO",sites);
  for (const [name,data] of Object.entries(docs)) put("public/" + name,JSON.stringify(data));
  const visible = [...Object.keys(docs),"site.mjs"];
  put("wrangler.json",JSON.stringify(configuration("VIDEO",sites,end,visible)));
  put("public/_headers",headers("VIDEO",sites,folder));
  const inspect = () => inspectSite(root,"VIDEO",sites,end,models,visible);
  const checked = inspect();
  assert.equal(checked.files.length,8);
  for (const entry of checked.files) {
    const bytes = readFileSync(join(root,entry.path));
    assert.equal(entry.bytes,bytes.length);
    assert.equal(entry.sha256,digest(bytes));
  }
  for (const file of ["worker.mjs","public/site.mjs","public/_internal/media/asset.jpg"]) {
    put(file,"changed");
    assert.notDeepEqual(inspect(),checked);
  }
  symlinkSync(resolve(root,"worker.mjs"),join(folder,"copy.mjs"));
  assert.throws(inspect,/UNSAFE_STATIC_FILE/);
  rmSync(join(folder,"copy.mjs"));
  put("public/other.bin","extra");
  assert.throws(inspect,/MODEL_INVENTORY/);
  const file = {path:"public/models/" + models.det.id + "/0.bin",bytes:models.det.size,sha256:models.det.id};
  verifyModelFiles([file],{det:models.det});
  assert.throws(() => verifyModelFiles([file],models),/INCOMPLETE/);
  assert.throws(() => verifyModelFiles([{...file,bytes:file.bytes-1}],{det:models.det}),/MISMATCH/);
});

test("CSP allows DESK's import map and embedded WASM while retaining the two-site opener", () => {
  const policy = deskPolicy(readFileSync("src/desk/chat/ui/index.html","utf8"));
  assert.equal(policy["Cross-Origin-Opener-Policy"],"same-origin-allow-popups");
  assert.match(policy["Content-Security-Policy"],/script-src 'self' 'wasm-unsafe-eval' 'sha256-/);
  assert.doesNotMatch(policy["Content-Security-Policy"],/'unsafe-eval'/);
  const peer = platformPolicy(sites.VIDEO.origin);
  assert.equal(peer["Cross-Origin-Opener-Policy"],"unsafe-none");
  assert.ok(peer["Content-Security-Policy"].includes("wss://" + sites.VIDEO.host));
});

const artifact = "b".repeat(64);
const record = {
  commit:release.commit, artifact, end, accountId:"a".repeat(32),
  origins:Object.fromEntries(names.map(n => [n,sites[n].origin])),
  models:Object.fromEntries(Object.entries(models).map(([key,model]) => [key,model.id])),
  local:true, visitorIsolation:true, realCore:true, byok:true, rights:true, distinctSpaceSecrets:true,
  recovery:{kind:"first",blockReady:true},
};

const versions = Object.fromEntries(order.map((name,i) => [name,"11111111-1111-4111-a111-11111111111" + i]));
const redeployment = {kind:"redeploy",versions,blockReady:true,dataCompatible:true,bindingsUnchanged:true,
  schema:1,previousArtifact:"d".repeat(64)};

test("redeploy pins the cutoff for idle spaces before any remote read and before each upload", t => {
  const external = mkdtempSync(join(tmpdir(),"plj-prior-release-"));
  t.after(() => rmSync(external,{recursive:true,force:true}));
  const file = join(external,"proof.json"), prior = join(external,"previous.json");
  const approved = {...env,PLJ_RELEASE_RECORD:file,PLJ_PREVIOUS_BUILD:prior,
    PLJ_APPROVE_DEPLOY:release.commit,CLOUDFLARE_ACCOUNT_ID:record.accountId};
  let reads = 0;
  const git = cmd => {
    if (cmd === "ls-remote") { reads++; return release.commit; }
    return {branch:"main",status:"","rev-parse":release.commit}[cmd];
  };
  const build = {commit:"2".repeat(40),clean:true,mode:"release",end,
    sites:Object.fromEntries(names.map(n => [n,{origin:sites[n].origin,worker:workers[n]}]))};
  function prepare(data = build) {
    const previousArtifact = digest(JSON.stringify(data));
    const proof = {...data,artifact:previousArtifact,generated:"2026-12-01T00:00:00Z",recovery:[],localWorkers:true};
    writeFileSync(prior,JSON.stringify(proof));
    writeFileSync(file,JSON.stringify({...record,recovery:{...redeployment,previousArtifact}}));
    return proof;
  }
  // A freshly approved candidate agrees with its own end in both cases.
  // The deployed cutoff must be independent of the candidate's approval.
  for (const oldEnd of ["2099-01-02T00:00:00Z","2098-12-31T00:00:00Z"]) {
    prepare({...build,end:oldEnd});
    assert.throws(() => authorize(approved,release,git,artifact),/DEMO_END_CHANGED/);
  }
  for (const invalid of [{mode:"rehearsal"},{clean:false},
    {sites:{...build.sites,VIDEO:{...build.sites.VIDEO,origin:sites.SOCIAL.origin}}},
    {sites:{...build.sites,SOCIAL:{...build.sites.SOCIAL,worker:"other"}}}]) {
    prepare({...build,...invalid});
    assert.throws(() => authorize(approved,release,git,artifact),/UNVERIFIED_PREVIOUS_BUILD/);
  }
  const valid = prepare();
  assert.throws(() => authorize({...approved,PLJ_PREVIOUS_BUILD:undefined},release,git,artifact),/EXTERNAL/);
  const initial = authorize(approved,release,git);
  for (const change of [{commit:"3".repeat(40)},{artifact:"0".repeat(64)},{localWorkers:false}]) {
    writeFileSync(prior,JSON.stringify({...valid,...change}));
    assert.throws(() => authorize(approved,release,git,artifact,initial),/UNVERIFIED_PREVIOUS_BUILD/);
  }
  writeFileSync(file,JSON.stringify(record));
  assert.throws(() => authorize(approved,release,git,artifact),/UNEXPECTED_PREVIOUS_BUILD/);
  assert.equal(reads,0);
  prepare();
  authorize(approved,release,git,artifact,initial);
  assert.equal(reads,1);
});

test("a changed artifact or approval record stops before a remote read, even on clean main", t => {
  const external = mkdtempSync(join(tmpdir(),"plj-record-"));
  t.after(() => rmSync(external,{recursive:true,force:true}));
  const file = join(external,"proof.json");
  writeFileSync(file,JSON.stringify(record));
  const approved = {...env,PLJ_RELEASE_RECORD:file,PLJ_APPROVE_DEPLOY:release.commit,CLOUDFLARE_ACCOUNT_ID:record.accountId};
  let reads = 0;
  const git = cmd => {
    if (cmd === "ls-remote") { reads++; return release.commit; }
    return {branch:"main",status:"","rev-parse":release.commit}[cmd];
  };
  const initial = authorize(approved,release,git);
  assert.throws(() => authorize(approved,release,git,"f".repeat(64),initial),/UNVERIFIED_RELEASE/);
  writeFileSync(file,JSON.stringify({...record,extra:"changed"}));
  assert.throws(() => authorize(approved,release,git,artifact,initial),/RELEASE_RECORD_CHANGED/);
  assert.equal(reads,0);
  writeFileSync(file,JSON.stringify(record));
  authorize(approved,release,git,artifact,initial);
  assert.equal(reads,1);
});

test("rehearsal, altered model/origin/cutoff, unapproved files and missing attestations cannot publish", t => {
  checkRecord(record,release,artifact);
  const reject = (changes,candidate = release,hash = artifact) =>
    assert.throws(() => checkRecord({...record,...changes},candidate,hash),/UNVERIFIED/);
  reject({},{...release,rehearsal:true});
  reject({commit:"abc"});
  reject({models:{...record.models,det:digest("mock")}});
  reject({origins:{...record.origins,SOCIAL:sites.VIDEO.origin}});
  reject({end:"2099-01-01T00:01:00Z"});
  reject({},release,"c".repeat(64));
  for (const name of ["local","visitorIsolation","realCore","byok","rights","distinctSpaceSecrets"])
    reject({[name]:false});
  const file = join(temporary(t),"record.json");
  writeFileSync(file,JSON.stringify(record));
  assert.throws(() => readRecord(file,process.cwd()),/EXTERNAL/);
  const approved = {...env,PLJ_APPROVE_DEPLOY:release.commit,PLJ_RELEASE_RECORD:file};
  const local = (cmd) => {
    assert.notEqual(cmd,"ls-remote");
    return {branch:"main",status:"","rev-parse":release.commit}[cmd];
  };
  assert.throws(() => authorize(approved,release,local),/EXTERNAL/);
  for (const patch of [{CI:"true"},{PLJ_APPROVE_DEPLOY:"abc"},{PLJ_WORKERS_SUBDOMAIN:"localcheck"}])
    assert.throws(() => authorize({...approved,...patch},release,local),/CLEAN_APPROVED/);
  for (const [type,value] of [["branch","dev"],["status","M code"],["rev-parse","changed"]])
    assert.throws(() => authorize(approved,release,cmd => cmd === type ? value : local(cmd)),/CLEAN_APPROVED/);
});

test("first deployment stops at every failure, redeploy returns to each prior version in reverse order", () => {
  const cases = rehearseRecovery();
  assert.equal(cases.length,8);
  for (const kind of ["first","redeploy"]) {
    const rows = cases.filter(r => r.kind === kind);
    assert.deepEqual(rows.map(r => r.failure),[null,"SOCIAL","VIDEO","DESK"]);
    assert.deepEqual(rows.map(r => r.writes.length),[3,1,2,3]);
    assert.deepEqual(rows.at(-1).recovery,["DESK","VIDEO","SOCIAL"]);
  }
  const plan = redeployment;
  checkRecovery(plan);
  for (const changes of [{kind:"unknown"},{kind:"first"},{blockReady:false},{schema:2},{bindingsUnchanged:false},
    {previousArtifact:undefined},{previousArtifact:"broken"},
    {dataCompatible:false},{versions:{}},{versions:{...versions,SOCIAL:versions.VIDEO}},
    {versions:{...versions,SOCIAL:versions.VIDEO.toUpperCase()}}])
    assert.throws(() => checkRecovery({...plan,...changes}),/UNSAFE/);
  let actions, deployed = [];
  assert.throws(() => rollout(plan,n => {
    if (n === "VIDEO") throw Error("changed SHA");
  },n => deployed.push(n),a => actions = a),/changed SHA/);
  assert.deepEqual(deployed,["SOCIAL"]);
  assert.deepEqual(actions,[{name:"SOCIAL",action:"verify-and-rollback",version:versions.SOCIAL}]);
});
