import assert from "node:assert/strict";
import test from "node:test";
import { Library } from "../src/platform/fixtures/catalog.ts";
import { localLimits } from "../src/desk/executor/read-ledger.ts";
import { festival, scheduled, festivalEdition } from "./festival.ts";

test("expanded feed and saved visitor spaces stay distinct from the default feed", () => {
  const feed = { posts:festival, scheduled, edition:festivalEdition };
  assert.equal(new Set([...festival,...scheduled].map(e => e.media)).size,130);
  for (const site of ["SOCIAL","VIDEO"]) {
    const standard = new Library(site);
    const expanded = new Library(site,feed);
    const rows = expanded.rows();
    assert.equal(standard.rows().length, site === "SOCIAL" ? 7 : 6);
    assert.equal(rows.length, site === "SOCIAL" ? 103 : 34);
    assert.equal(rows.some(row => row.postId === "1080"),site === "SOCIAL");
    assert.equal(new Set(rows.map(e=>e.service+"/"+e.postId)).size,rows.length);
    // An approved edition change hides additions on rollback, never
    // grants access to another visitor or blindly accepts unknown data.
    const classic = standard.rows();
    standard.restore(expanded.snapshot());
    assert.deepEqual(standard.rows(), classic);
    assert.equal(standard.find({service:"PHOTO",postId:"1080"}),undefined);
    expanded.restore(standard.snapshot());
    assert.deepEqual(expanded.rows(), rows);
    assert.throws(() => expanded.restore({...standard.snapshot(), edition:"unknown"}));
    assert.throws(() => new Library(site,{...feed,posts:[]}));
    assert.throws(() => new Library(site === "VIDEO" ? "SOCIAL" : "VIDEO",feed).restore(expanded.snapshot()));
    const visitor = new Library(site,feed);
    visitor.restore(expanded.snapshot());
    assert.deepEqual(visitor.rows(),rows);
  }
  assert.equal(localLimits().limits.remote,1000);
  assert.ok(localLimits().limits.remote > 12 + 137 * 2 * 3);
});
