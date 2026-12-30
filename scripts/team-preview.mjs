import { connectFixture } from "./fixture-connect.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { festival, scheduled } from "../src/platform/fixtures/festival.ts";

// Only these three origins are part of the review. This includes requests
// from popups. The model provider and local inference servers stay offline.
export async function openTeamPreview(context, sites) {
  const origins = new Set(Object.values(sites).map(row => row.origin));
  await context.route("**/*", route => origins.has(new URL(route.request().url()).origin)
    ? route.continue() : route.abort("blockedbyclient"));
  await context.routeWebSocket("**/*", socket => socket.close());
}

export async function checkTeamFeeds(context, desk, sites) {
  await connectFixture(desk);
  await desk.click("#show-guide");
  const {kits} = JSON.parse(readFileSync("scripts/people-release.json","utf8"));
  const links = await desk.locator("#reference-kit a[download], #kit-resources a[download]").evaluateAll(list => list.map(a=>a.href));
  const count = process.env.PLJ_SAMPLES_DIR || process.env.PLJ_LOCAL_RILEY ? 5 : 0;
  assert.equal(await desk.locator("#reference-kit").evaluate(el=>el.hidden), !count);
  assert.equal(await desk.locator("#kit-resources").evaluate(el=>el.hidden), !count);
  if (count) {
    assert.equal(links.length,count);
    assert.equal(new Set(links).size,count);
    for (const [index, url] of links.entries()) {
      assert.equal(new URL(url).origin,sites.DESK.origin);
      const hash = await desk.evaluate(async url => {
        const response = await fetch(url);
        if (!response.ok || !response.headers.get("content-type").startsWith("image/jpeg")) throw Error("Missing sample");
        return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await response.arrayBuffer())),
          n => n.toString(16).padStart(2,"0")).join("");
      },url);
      assert.equal(hash,kits.Riley[index]);
    }
    console.log("Kit downloads verified",count);
  }
  const excluded = ["samples/Jordan/original.jpg","samples/Casey/scene.jpg"];
  if (!count) excluded.push("face-1.jpg","original.jpg","scene.jpg");
  for (const path of excluded)
    assert.equal(await desk.evaluate(async path=>(await fetch(path)).status,path),404);
  await desk.locator("#guide-feeds").evaluate(el => { el.closest("details").open=true; });
  const feed = async (label, origin) => {
    const opened = context.waitForEvent("page");
    await desk.locator("#guide-feeds").getByRole("link", {name:new RegExp(label)}).click();
    const page = await opened;
    await page.waitForURL(origin + "/#home");
    return page;
  };
  const photo = await feed("Weave", sites.SOCIAL.origin);
  const frame = await feed("Frame", sites.VIDEO.origin);
  try {
    for (const [page, service, count] of [[photo,"PHOTO",101], [photo,"PROFILE",2], [frame,"VIDEO",34]]) {
      await page.locator('#root[data-page="home"] main article[data-post]').first().waitFor({timeout:8000});
      const ids = await page.locator('main article[data-post^="' + service + '/"]').evaluateAll(
        nodes => nodes.map(n => n.dataset.post));
      assert.equal(ids.length, count, service);
      assert.equal(new Set(ids).size, count);
      for (const row of scheduled) assert.ok(!ids.includes(row.service + "/" + row.postId));
      console.log("Team home", service, ids.length);
    }
    if (!process.env.PLJ_MEDIA_DIR) {
      await frame.goto(sites.VIDEO.origin + "/#post/VIDEO/2002");
      await frame.locator("main[data-post='VIDEO/2002'] video").waitFor();
      return;
    }
    await photo.goto(sites.SOCIAL.origin + "/#post/PHOTO/1080");
    await frame.goto(sites.VIDEO.origin + "/#post/VIDEO/2002");
    const img = photo.locator('#root[data-page="post"] [data-post="PHOTO/1080"] .picture img');
    await img.waitFor({timeout:8000});
    assert.equal(await img.evaluate(async el => {
      await el.decode();
      return el.naturalHeight > el.naturalWidth && getComputedStyle(el).objectFit === "contain";
    }), true);
    await frame.waitForFunction(() => document.querySelector('main[data-post="VIDEO/2002"] video')?.readyState >= 1,
      null, {timeout:8000});
    const video = await frame.locator("video").evaluate(v => [v.videoWidth, v.videoHeight, v.duration]);
    assert.deepEqual(video, [540, 960, festival.find(p => p.service === "VIDEO" && p.postId === "2002").duration]);
    console.log("Team preview: Weave 1080 portrait, Frame 2002", video);
  } finally {
    await photo.close();
    await frame.close();
  }
}
