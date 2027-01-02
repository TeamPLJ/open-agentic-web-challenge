import { names, settings, publicFiles, workers } from "./sites.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { existsSync, linkSync, renameSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { digest, files, mediaFor } from "../src/platform/compare/manifest.ts";
import { assembleParts, splitModels, shufflePacket, packetOptions } from "./build-models.ts";
import { rehearsalModels } from "./deploy-rehearsal.mjs";
import { verifyWasm } from "./check-worker.mjs";
import { spawnSync } from "node:child_process";
import { localModels } from "../src/site-config.ts";
import { models, partSize, publicPart, wirePart, wireSize, wireVersion } from "../src/desk/investigation/model-versions.ts";
import { installNotices, checkNoticeVersions, verifyNotices } from "./deploy-notices.mjs";
import { configuration, headers, inspectSite, inventoryRelease, verifyConfig, verifyMediaEdition, verifyModelFiles, deskPolicy, platformPolicy } from "./deploy-files.mjs";
import { authorize, parseEnd, checkRecord, checkRecovery, options, order, publication, publishEnvironment, readRecord, rehearseRecovery, requireAbsent, rollout, verifySource } from "./deploy-guard.mjs";

test("the offline OCR build serves the worker's referenced license and third-party terms", t => {
  for (const name of ["tesseract.js", "tesseract.js-core"]) {
    const {version} = JSON.parse(readFileSync("node_modules/" + name + "/package.json", "utf8"));
    assert.equal(version, "7.0.0", "Check the prebuilt worker and native credits when updating " + name);
  }
  const dir = mkdtempSync(join(tmpdir(), "ocr-notices-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const build = spawnSync(process.execPath, ["scripts/build-ocr.ts", dir], { encoding:"utf8" });
  assert.equal(build.status, 0, build.stderr);
  const read = name => readFileSync(join(dir, name), "utf8");
  const linked = read("worker.min.js").match(/see ([\w.-]+\.LICENSE\.txt)/)?.[1];
  assert.equal(linked, "worker.min.js.LICENSE.txt");
  assert.equal(read(linked), readFileSync("node_modules/tesseract.js/dist/" + linked, "utf8"));
  if (!process.env.PLJ_NOTICE_DIR) {
    assert.ok(!existsSync(join(dir,"THIRD_PARTY_NOTICES.txt")));
    return;
  }
  const notices = read("THIRD_PARTY_NOTICES.txt");
  assert.equal(digest(notices),"997ee61f345b485140f3dee64befabb0f72b498e16f4e186bd9532ce46afc6bc");
  for (const file of ["tesseract.js-core/LICENSE", "bmp-js/LICENSE", "regenerator-runtime/LICENSE",
      "is-url/LICENSE-MIT", "idb-keyval/LICENCE", "zlibjs/LICENSE"]) {
    assert.ok(notices.includes(readFileSync("node_modules/" + file, "utf8").trim()), file);
  }
  for (const name of ["base64-js", "ieee754", "buffer", "Independent JPEG Group", "WebP", "Leptonica",
      "OpenLibm", "tessdata", "wasm-feature-detect"]) assert.ok(notices.includes(name), name);
  assert.doesNotMatch(notices, /\/Users\/|\/Volumes\/|node_modules\/|^#!|BEGIN PRIVATE KEY/m);
});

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
  assert.throws(() => verifyNotices(entries,html.replace("Models"," ")),/MISSING_NOTICE_LINK/);
  assert.throws(() => verifyNotices(entries,html.replace("<a ","<div ")),/MISSING_NOTICE_LINK/);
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

function modelFiles(versions) {
  return Object.values(versions).flatMap(model => model.wire.flatMap((packets,index) => [
    ...packets.map((packet,i) => ({path:"public/models/" + model.id + "/" + wireVersion + "/" + index + "/" + i + ".bin", ...packet})),
    {path:"public/models/" + model.id + "/" + index + ".bin",
      bytes:Math.min(partSize,model.size-index*partSize),sha256:model.parts[index]},
  ]));
}

test("open #216 tabs retain all 21 model URLs with the same lengths and hashes", () => {
  const legacy = Object.entries(models).flatMap(([name,model]) => model.parts.map((sha256,i) => ({
    path:publicPart(name,i), bytes:Math.min(partSize,model.size-i*partSize), sha256,
  })));
  assert.equal(legacy.length,21);
  // Fingerprint of the path, byte length and SHA-256 entries from release 07e6e2e.
  assert.equal(digest(JSON.stringify(legacy)),"b7940bbb37b53013e3bcf81e6e5cacca3eb1333ae49e581b5afe0db4f941214a");
});

test("model transfer addresses preserve the original parts and reject phantom packets", () => {
  assert.equal(wireSize * 4,partSize);
  assert.equal(publicPart("auraface",0),"models/" + models.auraface.id + "/0.bin");
  assert.equal(wirePart("auraface",0,3),"models/" + models.auraface.id + "/v2/0/3.bin");
  assert.equal(wirePart("auraface",12,1),"models/" + models.auraface.id + "/v2/12/1.bin");
  for (const [index,packet] of [[0,4],[0,-1],[0,0.5],[12,2],[13,0],[0.5,0],[-1,0],[0,NaN],[0,Infinity]])
    assert.throws(() => wirePart("auraface",index,packet),/Invalid/);
  assert.throws(() => wirePart("det",0,1),/Invalid/);
  assert.deepEqual(shufflePacket(Buffer.from("abcdefghijk")),Buffer.from("aeibfjcgkdh"));
});

test("only the isolated rehearsal tree can receive substitute inputs; the release catalog rejects it", t => {
  const root = temporary(t,"rehearsal-");
  const bad = temporary(t,"release-");
  assert.throws(() => rehearsalModels(bad), /ISOLATED/);
  const versions = rehearsalModels(root);
  const source = resolve(root,"desk/public/models");
  for (const key of Object.keys(models)) assert.notEqual(versions[key].id,models[key].id);
  assert.equal(versions.auraface.parts.length,2);
  const packets = join(source,versions.auraface.id,wireVersion);
  for (const {id,parts,size} of Object.values(versions)) {
    for (const [i,hash] of parts.entries()) {
      const part = readFileSync(join(source,id,i+".bin"));
      assert.equal(part.length,Math.min(partSize,size-i*partSize));
      assert.equal(digest(part),hash);
    }
  }
  for(let i=0;i<4;i++) assert.equal(gunzipSync(readFileSync(join(packets,"0/"+i+".bin"))).length,wireSize);
  assert.ok(!existsSync(join(packets,"0/4.bin")));
  assert.equal(gunzipSync(readFileSync(join(packets,"1/0.bin"))).length,258);
  assert.ok(!existsSync(join(packets,"1/1.bin")));
  verifyModelFiles(modelFiles(versions),versions,resolve(root,"desk"));
  assert.throws(() => inventoryRelease(root,{versions,rehearsal:false}),/MODEL_VERSION_DRIFT/);
  assert.throws(() => assembleParts(models,source,join(bad,"models")),/UNEXPECTED/);
  assert.ok(!existsSync(join(bad,"models")));
  const mixed = resolve(bad,"mixed");
  mkdirSync(mixed);
  for (const model of Object.values(models)) mkdirSync(join(mixed,model.id));
  writeFileSync(join(mixed,"unexpected.bin"),"substitute");
  assert.throws(() => assembleParts(models,mixed),/UNEXPECTED/);
  rmSync(join(mixed,"unexpected.bin"));
  writeFileSync(join(mixed,models.det.id,"0.bin"),Buffer.alloc(models.det.size));
  assert.throws(() => assembleParts(models,mixed),/MODEL_PART_MISMATCH/);
});

test("compressed inventory binds bytes, decompressed size, original parts and the whole model", t => {
  const root = resolve(temporary(t));
  const original = Buffer.from("one two three!");
  const id = digest(original);
  const versions = { one:{id, size:original.length, parts:[id]} };
  const input = join(root,"input");
  writeFileSync(input,original);
  const source = join(root,"raw");
  splitModels(versions,[input],source);
  mkdirSync(join(root,"public"));
  const packed = assembleParts(versions,source,join(root,"public/models"));
  const [file,legacy] = modelFiles(packed);
  const check = (files=[file,legacy],catalog=packed) => verifyModelFiles(files,catalog,root);
  check();
  assert.throws(() => check([file]),/INCOMPLETE/);
  assert.throws(() => check([legacy]),/INCOMPLETE/);
  assert.throws(() => check([file,file,legacy]),/MISMATCH/);
  assert.throws(() => check([file,legacy,legacy]),/MISMATCH/);
  assert.throws(() => check([file,legacy,{...legacy,path:"public/models/"+id+"/1.bin"}]),/MISMATCH/);
  assert.throws(() => check([{...file,bytes:file.bytes-1},legacy]),/MISMATCH/);
  assert.throws(() => check([{...file,sha256:digest("different wire")},legacy]),/MISMATCH/);
  assert.throws(() => check([file,{...legacy,bytes:legacy.bytes-1}]),/MISMATCH/);
  assert.throws(() => check([file,{...legacy,sha256:digest("different original")}]),/MISMATCH/);
  assert.throws(() => check([file,legacy],versions),/INCOMPLETE/);
  const oldPath = join(root,legacy.path);
  for (const changed of [original.subarray(1),Buffer.alloc(original.length)]) {
    writeFileSync(oldPath,changed);
    assert.throws(() => check(),/MISMATCH/);
  }
  writeFileSync(oldPath,original);
  const path = join(root,file.path);
  const changedHeader = readFileSync(path);
  changedHeader[4] ^= 1;
  writeFileSync(path,changedHeader);
  assert.throws(() => check(),/PACKET_MISMATCH/);
  function replace(data) {
    const bytes = gzipSync(shufflePacket(data),packetOptions);
    writeFileSync(path,bytes);
    const entry = {bytes:bytes.length,sha256:digest(bytes)};
    Object.assign(file,entry);
    packed.one.wire[0][0] = entry;
  }
  replace(original.subarray(1));
  assert.throws(() => check(),/PACKET_SIZE/);
  replace(Buffer.alloc(original.length+1));
  assert.throws(() => check(),{code:"ERR_BUFFER_TOO_LARGE"});
  replace(Buffer.alloc(original.length));
  assert.throws(() => check(),/PART_MISMATCH/);
  packed.one.parts = [digest(Buffer.alloc(original.length))];
  assert.throws(() => check(),/MODEL_MISMATCH/);
});

test("splitter checks input size, part manifest, total digest and exact count", t => {
  const root = resolve(temporary(t));
  const path = join(root,"input");
  const bytes = Buffer.from("rehearsal");
  writeFileSync(path,bytes);
  const model = {id:digest(bytes),size:bytes.length,parts:[digest(bytes)]};
  function split(dir, change = {}, inputs = [path]) {
    splitModels({test:{...model,...change}},inputs,join(root,dir));
  }
  assert.throws(() => split("missing",{},[]),/COUNT/);
  assert.throws(() => split("size",{size:model.size+1}),/WRONG_MODEL_SIZE/);
  assert.throws(() => split("id",{id:digest("v2")}),/WRONG_MODEL_VERSION/);
  assert.throws(() => split("parts",{parts:[digest("other")]}),/PART_MISMATCH/);
  assert.throws(() => split("count",{size:partSize+1}),/INVALID_MODEL_VERSION/);
  assert.throws(() => split("escape",{id:"../"}),/INVALID_MODEL_VERSION/);
  symlinkSync(path,join(root,"linked"));
  assert.throws(() => split("symbolic",{},[join(root,"linked")]),/MODEL_INPUT_LINK/);
  linkSync(path,join(root,"other-name"));
  assert.throws(() => split("hard",{},[path]),/MODEL_INPUT_LINK/);
  rmSync(join(root,"other-name"));
  split("ok");
  const source = join(root,"ok");
  const dir = join(source,model.id);
  const file = join(dir,"0.bin");
  const check = () => assembleParts({test:model},source);
  check();
  writeFileSync(file,"x");
  assert.throws(check,/PART_SIZE/);
  writeFileSync(file,Buffer.alloc(model.size));
  assert.throws(check,/PART_MISMATCH/);
  rmSync(file);
  assert.throws(check,/MISSING/);
  symlinkSync(path,file);
  assert.throws(check,/PART_SIZE/);
  rmSync(file);
  linkSync(path,file);
  assert.throws(check,/PART_SIZE/);
  rmSync(file);
  writeFileSync(file,bytes);
  writeFileSync(join(dir,"1.bin"),"extra");
  assert.throws(check,/UNEXPECTED/);
  rmSync(join(dir,"1.bin"));
  const other = digest("v2");
  renameSync(dir,join(source,other));
  assert.throws(() => assembleParts({test:{...model,id:other}},source),/MODEL_MISMATCH/);
  const alias = join(root,"alias");
  symlinkSync(source,alias);
  assert.throws(() => assembleParts({test:model},alias),/MODEL_DIRECTORY/);
});

const env = {PLJ_WORKERS_SUBDOMAIN:"candidate-2", DEMO_END_AT:"2099-01-01T00:00:00Z"};
const release = {...options(["--publish"],env), commit:"1".repeat(40)};
const {sites,end} = release;

test("chat builds reject impossible UTC cutoffs before compiling into the new directory", t => {
  const out = join(temporary(t,"release-"),"desk/public");
  const result = spawnSync(process.execPath,["scripts/build-chat.ts","--production",out],{
    encoding:"utf8",env:{PATH:process.env.PATH, PLJ_WORKERS_SUBDOMAIN:env.PLJ_WORKERS_SUBDOMAIN,
      DEMO_END_AT:"2099-02-29T12:00:00Z"}
  });
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/INVALID_DEMO_END_AT/);
  assert.ok(!existsSync(out));
});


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
      if (name !== "DESK") assert.deepEqual(publicFiles(name,current)["agent-manifest.json"].allowed_peers,[current[name].origin]);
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

test("only an explicit festival flag selects the additional media and matching Worker edition", () => {
  assert.equal(release.edition,"classic");
  const expanded = options(["--check"],{...env,PLJ_FEED_EDITION:"festival"});
  assert.equal(expanded.edition,"festival");
  assert.throws(() => options(["--check"],{...env,PLJ_FEED_EDITION:"other"}),/INVALID_FEED_EDITION/);
  const entries = {};
  for (const site of ["SOCIAL","VIDEO"]) {
    const visible = ["agent-manifest.json","site.mjs"];
    const config = configuration(site,sites,end,visible,expanded.edition);
    assert.equal(config.vars.FEED_EDITION,"festival");
    verifyConfig(config,site,sites,end,visible,"festival");
    assert.throws(() => verifyConfig(config,site,sites,end,visible),/CONFIG_DRIFT/);
    assert.deepEqual(mediaFor(site),files);
    assert.throws(() => mediaFor(site,"expanded"),/INVALID_FEED_EDITION/);
    const all = mediaFor(site,"festival");
    assert.ok(all.length > files.length);
    const originals = all.flatMap(id => (site === "VIDEO" ? ["jpg","mp4"] : ["jpg"]).map(ext => {
      const file = id + "." + ext;
      return {path:"public/_internal/media/" + file, sha256:files.includes(id)
        ? digest(readFileSync("src/platform/media/" + file)) : digest("unreviewed")};
    }));
    entries[site] = {files:originals};
  }
  assert.throws(() => verifyMediaEdition(entries),/MEDIA_INVENTORY_MISMATCH/);
  assert.throws(() => verifyMediaEdition(entries,"festival"),/MEDIA_EDITION_MISMATCH festival/);
  entries.VIDEO.files.pop();
  assert.throws(() => verifyMediaEdition(entries,"festival"),/MEDIA_INVENTORY_MISMATCH/);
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
});

test("CSP allows DESK's import map and embedded WASM while retaining the two-site opener", async () => {
  const policy = deskPolicy(readFileSync("src/desk/chat/ui/index.html","utf8"));
  assert.equal(policy["Document-Isolation-Policy"],"isolate-and-require-corp");
  assert.equal(policy["Cross-Origin-Opener-Policy"],"same-origin-allow-popups");
  assert.match(policy["Content-Security-Policy"],/script-src 'self' 'wasm-unsafe-eval' 'sha256-/);
  assert.doesNotMatch(policy["Content-Security-Policy"],/'unsafe-eval'/);
  const peer = platformPolicy(sites.VIDEO.origin);
  assert.equal(peer["Cross-Origin-Opener-Policy"],"unsafe-none");
  assert.ok(peer["Content-Security-Policy"].includes("wss://" + sites.VIDEO.host));
  const dev = deskPolicy(readFileSync("src/desk/chat/ui/index.html","utf8"),true);
  assert.doesNotMatch(policy["Content-Security-Policy"],/localhost|127\.0\.0\.1/);
  for (const base of localModels) assert.ok(dev["Content-Security-Policy"].includes(base + "/chat/completions"));
  for (const suffix of ["","-simd","-relaxedsimd"])
    await verifyWasm(readFileSync("node_modules/tesseract.js-core/tesseract-core" + suffix + "-lstm.wasm.js"));
  await assert.rejects(verifyWasm(Buffer.from("invalid")),/missing OCR/);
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

test("a first deploy requires an explicit absence for this account and this Worker", () => {
  const error = {status:1, stderr:"A request to the Cloudflare API (/accounts/" + record.accountId +
    "/workers/scripts/plj-weave/deployments) failed.\n [code: 10007]"};
  const check = result => requireAbsent(record.accountId,"SOCIAL",result);
  check(error);
  for (const other of [{status:0},{status:1,stderr:""},{...error,error:Error("timeout")},
      {...error,stderr:error.stderr.replace("10007","10000")},
      {...error,stderr:error.stderr.replace(record.accountId,"b".repeat(32))}])
    assert.throws(() => check(other),/CANNOT_CONFIRM_NEW_WORKER/);
  assert.throws(() => requireAbsent(record.accountId,"VIDEO",error),/CANNOT_CONFIRM_NEW_WORKER/);
});

test("only a new platform gets its own secret on stdin, never Desk or a redeploy", t => {
  const dir = mkdtempSync(join(tmpdir(),"first-publication-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const absent = () => {};
  assert.throws(() => publication(record.recovery, absent, () => Buffer.alloc(32)),/DUPLICATE_SPACE_SECRET/);
  assert.throws(() => publication(record.recovery, absent, () => Buffer.alloc(31)),/INVALID_SPACE_SECRET/);
  for (const conflict of names) {
    assert.throws(() => publication(record.recovery, site => {
      if (site === conflict) throw Error("EXISTING_SITE");
    }, () => assert.fail("key generated before checking every site")),/EXISTING_SITE/);
  }
  const first = publication(record.recovery, absent);
  const again = publication(redeployment, () => assert.fail("checked as new"), () => assert.fail("regenerated key"));
  const distinct = new Set();
  for (const site of names) {
    const file = join(dir,site + ".json");
    writeFileSync(file,JSON.stringify({name:workers[site]}));
    const {args,io} = first(site,file);
    const plain = ["deploy","--strict","--config",resolve(file)];
    assert.deepEqual(again(site,file),{args:plain,io:{stdio:["ignore","inherit","inherit"]}});
    if (site === "DESK") {
      assert.deepEqual(first(site,file),again(site,file));
      continue;
    }
    assert.throws(() => first(site === "VIDEO" ? "SOCIAL" : "VIDEO",file), /WRONG_UPLOAD_TARGET/);
    assert.deepEqual(args,[...plain,"--secrets-file","/dev/stdin"]);
    assert.deepEqual(io.stdio,["pipe","inherit","inherit"]);
    const body = JSON.parse(io.input);
    assert.deepEqual(Object.keys(body),["SPACE_SECRET"]);
    assert.ok(Buffer.from(body.SPACE_SECRET,"base64").length === 32);
    distinct.add(body.SPACE_SECRET);
  }
  assert.equal(distinct.size,2);
});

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

test("Desk links the complete reviewed notices when provided", t => {
  const page = readFileSync("src/desk/chat/ui/index.html","utf8");
  const out = temporary(t,"model-notices-");
  const index = join(out,"index.html");
  writeFileSync(index,page);
  if (!process.env.PLJ_NOTICE_DIR) {
    assert.throws(() => installNotices(out),/EXTERNAL_NOTICE/);
    assert.equal(readFileSync(index,"utf8"),page);
    return;
  }
  installNotices(out,process.env.PLJ_NOTICE_DIR);
  const body = readFileSync(join(out,"model-notices.txt"));
  for (const name of ["ONNX Runtime Web and Common","THIRD PARTY SOFTWARE NOTICES","YuNet",
      "SFace","AuraFace","Meta Platforms","Chad Loder"]) assert.ok(body.includes(name),name);
  assert.doesNotMatch(body.toString(),/\/Users\/|\/Volumes\/|node_modules\/|BEGIN PRIVATE KEY/);
  const files = ["model-notices.txt","ocr/THIRD_PARTY_NOTICES.txt","ocr/worker.min.js.LICENSE.txt"].map(file =>
    ({path:"public/"+file,sha256:digest(readFileSync(join(out,file)))}));
  verifyNotices(files,readFileSync(index,"utf8"));
  assert.throws(() => verifyNotices(files,page),/MISSING_NOTICE_LINK/);
});
