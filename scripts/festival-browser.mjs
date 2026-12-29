import { checkByok } from "./byok-flow.mjs";
import assert from "node:assert/strict";
import { festival, scheduled } from "../src/platform/fixtures/festival.ts";

const portraitClips = new Set(["2002", "2005", "2027", "2028", "2029", "2030"]);
const tallPhotos = new Set(["1020", "1089", "1100"]);
const portraitPhotos = new Set(["1001", "1008", "1011", "1015", "1023", "1038", "1053", "1068",
  "1074", "1076", "1078", "1080", "1082", "1083", "1087", "1091", "1095"]);

export async function checkFestival(browser, sites, controls = false) {
  const context = await browser.newContext();
  try {
    context.setDefaultTimeout(15000);
    const origins = new Set([sites.DESK.origin, sites.SOCIAL.origin, sites.VIDEO.origin]);
    const blocked = [];
    await context.route("**/*", route => {
      if (origins.has(new URL(route.request().url()).origin)) return route.continue();
      blocked.push(route.request().resourceType());
      return route.abort();
    });
    await runFestival(context, sites, controls);
    await checkByok(context, sites, scheduled.find(post=>post.service==="VIDEO"));
    assert.deepEqual(blocked, []);
  } finally {
    await context.close();
  }
}

async function runFestival(context, sites, controls) {
  const page = await context.newPage();
  const issues = [];
  page.on("pageerror", e => issues.push(e.name));
  page.on("response", r => {if (r.status() >= 400) issues.push([new URL(r.url()).pathname,r.status()]);});

  await page.setViewportSize({ width: 390, height: 844 });
  const initial = festival.filter(p => p.service === "VIDEO");
  assert.ok(initial.length);
  const video = sites.VIDEO.origin;
  await page.goto(video + "/");
  await page.locator("#root[data-role]").waitFor({state:"attached"});
  await page.locator('article[data-post="VIDEO/' + initial[0].postId + '"] .thumb').click();
  await page.locator('main[data-post="VIDEO/' + initial[0].postId + '"]').waitFor();
  const checkClip = async entry => {
    const player = page.locator("video");
    const id = entry.postId;
    const route = video + "/private/play/VIDEO/" + id + "/1";
    await page.waitForFunction(url => {
      const v = document.querySelector("video");
      return v && v.src === url && v.readyState >= 1;
    }, route);
    const layout = await player.evaluate(v => {
      const rect = v.getBoundingClientRect();
      return v.parentElement.matches('.player.vertical') && getComputedStyle(v).objectFit === 'contain' &&
        rect.width > 0 && Math.abs(rect.width * 16 / 9 - rect.height) <= 1 &&
        rect.top >= document.querySelector('.top').getBoundingClientRect().bottom &&
        rect.bottom <= document.querySelector('.bottom').getBoundingClientRect().top;
    });
    assert.ok(layout, "VIDEO/" + id + " portrait player");
    await checkByline(page.locator("main"), entry);
    const media = await player.evaluate(async v => {
      await v.play();
      await new Promise(resolve => v.requestVideoFrameCallback(resolve));
      v.pause();
      return [v.videoWidth, v.videoHeight, v.duration];
    });
    assert.deepEqual(media,[540,960,entry.duration]);
    assert.equal(entry.duration, portraitClips.has(id) ? 15 : 16, "VIDEO/" + id);
    for (const second of id === "2005" ? [8, 12] : [12]) {
      await page.locator("#seek-form input").fill("00:" + String(second).padStart(2,"0"));
      await page.locator("#seek-form button").click();
      await page.waitForFunction(t => {
        const v = document.querySelector("video");
        return v && !v.seeking && Math.abs(v.currentTime - t) < 1;
      },second);
      await player.evaluate(v => v.pause());
      assert.equal(await page.locator("#seek-form input").getAttribute("aria-invalid"),null);
      if (second === 8) {
        for (const invalid of ["00:15","00:16"]) {
          await page.locator("#seek-form input").fill(invalid);
          await page.locator("#seek-form button").click();
          assert.equal(await page.locator("#seek-form input").getAttribute("aria-invalid"),"true");
          assert.ok(await page.locator("#seek-form input").evaluate(el => el === document.activeElement));
          assert.ok(await page.locator("#seek-error").isVisible());
          assert.equal(await page.locator("#toast.show").count(), 0);
          assert.ok(await player.evaluate(v => Math.abs(v.currentTime - 8) < 1));
        }
      }
    }
    const result = await page.evaluate(async url => {
      const range = await fetch(url, {headers:{Range:"bytes=3-17"}});
      const jpg = await fetch(url.replace("/play/","/preview/"));
      return [range.status,(await range.arrayBuffer()).byteLength,range.headers.get("content-range"),
        jpg.status,jpg.headers.get("content-type").split(";")[0]];
    },route);
    assert.deepEqual(result.slice(0,2),[206,15]);
    assert.match(result[2],/^bytes 3-17[/]\d+$/);
    assert.deepEqual(result.slice(3),[200,"image/jpeg"]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    console.log("Frame",id,...media,"playing, seek",id === "2005" ? "00:08 / 00:12, 00:15 and 00:16 rejected" : "00:12", "Range 206, poster 200");
  };
  if (!controls) for (const p of initial) {
    await page.goto(video + "/#post/VIDEO/" + p.postId);
    await checkClip(p);
  }
  if (process.env.PLJ_SHOTS) await page.screenshot({path:process.env.PLJ_SHOTS+"/frame-mobile.png"});
  for (const name of ["SOCIAL","VIDEO"]) {
    const target = sites[name].origin;
    const entries = festival.filter(p => (p.service === "VIDEO") === (name === "VIDEO"));
    if (!entries.length) continue;
    await page.goto(target + "/#home");
    await page.locator("#root[data-role]").waitFor({state:"attached"});
    const state = () => page.evaluate(async () => (await fetch("/private/state")).json());
    const source = await state();
    assert.equal(source.posts.length,entries.length+(name === "VIDEO"?6:7));
    const init = new Set(source.posts.map(p=>p.service+"/"+p.postId));
    for (const p of entries) {
      const post = source.posts.find(x => x.service === p.service && x.postId === p.postId);
      assert.ok(post);
      assert.equal(post.alias,p.alias);
      assert.equal(post.displayName,p.name);
      assert.equal(post.vertical,p.vertical);
      assert.equal(post.caption,p.caption);
      assert.deepEqual(post.comment,p.comment);
      assert.equal(post.postedAt,p.postedAt);
    }
    for (const p of scheduled.filter(p => (p.service === "VIDEO") === (name === "VIDEO"))) {
      assert.ok(!init.has(p.service+"/"+p.postId));
    }
    assert.equal(JSON.stringify(source).includes('"fixture"'),false);
    assert.equal(JSON.stringify(source).includes('"media"'),false);
    const imgs = page.locator("main img[loading=lazy]");
    if (entries.length >= 20) {
      await page.waitForFunction(() => document.querySelector("main img[loading=lazy]")?.naturalWidth);
      const loaded = await imgs.evaluateAll(nodes=>nodes.filter(img=>img.naturalWidth>0).length);
      assert.ok(loaded > 0 && loaded < await imgs.count());
      console.log(name,"lazy",loaded,await imgs.count());
    }
    await checkCards(page, entries);
    if (process.env.PLJ_SHOTS) await page.screenshot({path:process.env.PLJ_SHOTS+"/"+name+"-mobile.png"});
    const extra = scheduled.filter(p => (p.service === "VIDEO") === (name === "VIDEO"));
    await publishReserved(page,name,extra,controls ? null : checkClip);
    const updated = await state();
    assert.equal(updated.posts.length,source.posts.length+extra.length);
    await page.goto(target + "/#home");
    await page.locator('#root[data-page="home"] main article').first().waitFor();
    await checkCards(page, extra);
    if (name === "SOCIAL") {
      if (!controls) await inspectPhotos(page, [...entries,...extra], updated);
    }
    else {
      await page.locator('.tags a[href="#tag/vertical"]').click();
      await page.locator('.tags a[href="#tag/vertical"][aria-current]').waitFor();
      assert.equal(await page.locator("main article").count(), entries.length + extra.length);
      assert.equal(await page.locator("main .portrait .thumb.vertical").count(), entries.length + extra.length);
    }
  }
  assert.deepEqual(issues,[]);
  await page.close();
}

async function checkByline(container, entry) {
  const author = container.locator(".by, .owner a, .channel");
  assert.ok((await author.textContent()).includes(entry.name));
  assert.ok((await author.textContent()).includes("@" + entry.alias));
  const time = container.locator("time");
  assert.ok((await time.innerText()).trim());
  const stamp = await time.getAttribute("datetime");
  assert.ok(Number.isFinite(Date.parse(stamp)));
  if (entry.postedAt) assert.equal(stamp, entry.postedAt);
  if (entry.service === "PHOTO" || await container.evaluate(el => el.matches("main"))) {
    const comment = container.locator(".post-comment");
    assert.equal(await comment.locator("b").textContent(), "@" + entry.comment.by);
    assert.ok((await comment.innerText()).includes(entry.comment.text));
  }
}

async function checkCards(page, entries) {
  for (const entry of entries) {
    const id = entry.service + "/" + entry.postId;
    const card = page.locator('main article[data-post="' + id + '"]');
    await checkByline(card, entry);
    const preview = card.locator(".picture img, .thumb img");
    assert.equal(await preview.getAttribute("loading"), "lazy");
    if (entry.vertical) {
      assert.ok(await preview.evaluate(img => {
        const thumb = img.parentElement;
        const box = thumb.getBoundingClientRect();
        return thumb.matches(".portrait .thumb.vertical") && getComputedStyle(img).objectFit === "contain" &&
          box.width > 0 && Math.abs(box.height - box.width * 16 / 9) <= 1;
      }), id);
    }
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

async function publishReserved(page, name, entries, checkClip) {
  for (const entry of entries) {
    const id = entry.service+"/"+entry.postId;
    const identity = entry.alias === "demo" ? "AUTHOR" : "STUDIO";
    const switchTo = async actor => {
      await page.locator("[data-act=accounts]:visible").first().click();
      await page.locator("dialog [data-id="+actor+"][data-act=role]").click();
      const role = actor === "VIEWER" ? "VIEWER" : "AUTHOR";
      const alias = actor === "VIEWER" ? "visitor" : entry.alias;
      await page.locator('#root[data-role='+role+'][data-alias="'+alias+'"]').waitFor({state:"attached"});
      await page.locator('dialog[open]').waitFor({state:"hidden"});
    };
    await switchTo(identity);
    await page.locator("[data-act=compose]:visible").first().click();
    const option = page.locator("#publish label").filter({hasText:id});
    await option.scrollIntoViewIfNeeded();
    await option.locator("img").evaluate(img => img.decode());
    await option.locator("input").check();
    await page.locator("#publish button").click();
    await page.waitForURL("**/#post/"+id);
    await page.locator('main [data-post="'+id+'"],main[data-post="'+id+'"]').first().waitFor({state:"attached"});
    if (name === "VIDEO" && checkClip) await checkClip(entry);
    await switchTo("VIEWER");
    const post = await page.evaluate(async target => {
      const state = await (await fetch("/private/state")).json();
      return state.posts.find(p=>p.service+"/"+p.postId===target);
    },id);
    assert.equal(post.caption,entry.caption);
    assert.equal(post.alias,entry.alias);
    assert.deepEqual(post.comment,entry.comment);
    assert.ok(Number.isFinite(Date.parse(post.postedAt)));
    const detail = page.locator(name === "VIDEO" ? "main" : "main article");
    await checkByline(detail, {...entry, postedAt:post.postedAt});
    console.log("New post",id,"by",entry.alias,"visible in this visitor space");
  }
}

// Force the entire synthetic feed through the same visitor-scoped thumbnail
// route after measuring how many images loaded on the first screen.
async function inspectPhotos(page, entries, state) {
  const ids = new Set(entries.map(e=>e.postId));
  const posts = state.posts.filter(p=>p.service==="PHOTO" && ids.has(p.postId));
  assert.equal(posts.length, entries.length);
  for (let i=0; i<posts.length; i+=4) {
    const reply = await page.evaluate(async pages => Promise.all(pages.map(async p => {
      const response = await fetch("/private"+p.previewRef, {cache:"no-store"});
      const blob = await response.blob();
      const image = await createImageBitmap(blob);
      const dimensions = [image.width,image.height];
      image.close();
      return [response.status,blob.type,...dimensions];
    })), posts.slice(i,i+4));
    for (const [index,[status,type,w,h]] of reply.entries()) {
      const id = posts[i+index].postId;
      assert.equal(status,200);
      assert.equal(type,"image/jpeg");
      assert.ok(Math.min(w,h) >= 640, "PHOTO/" + id + " too small");
      if (tallPhotos.has(id)) assert.equal(w * 16, h * 9, "PHOTO/" + id + " should be 9:16");
      else if (portraitPhotos.has(id))
        assert.ok(Math.abs(w - h * 3/4) <= 1, "PHOTO/" + id + " should be 3:4");
      else assert.ok(w >= 700 && w === h, "PHOTO/" + id + " should remain square");
    }
  }
  console.log("Weave decoded",posts.length,"private photos");
  await checkPhotoLayout(page);
}

// Use real visitor previews, including the newly published mirror selfie.
// Test the visible box as well as the JPEG, since cover can hide a face
// even when the correct file is delivered.
async function checkPhotoLayout(page) {
  const initial = page.viewportSize();
  for (const viewport of [initial, {width:1280, height:800}]) {
    await page.setViewportSize(viewport);
    for (const id of ["1002", ...portraitPhotos, ...tallPhotos]) {
      const post = "PHOTO/" + id;
      const selector = 'main [data-post="' + post + '"] .picture img';
      const feed = page.locator('#root[data-page="home"] ' + selector);
      await feed.scrollIntoViewIfNeeded();
      // Native lazy images start fetching on a later intersection tick. Calling
      // decode() before that tick can reject even with a valid JPEG.
      const waitForImage = scope => page.waitForFunction(selector => {
        const img = document.querySelector(selector);
        return img?.complete && img.naturalWidth > 0;
      }, '#root[data-page="' + scope + '"] ' + selector);
      await waitForImage("home");
      const source = await feed.evaluate(async img => {
        await img.decode();
        const box = img.parentElement.getBoundingClientRect();
        return {url:img.currentSrc, fit:getComputedStyle(img).objectFit, width:box.width,
          height:box.height, ratio:img.naturalHeight / img.naturalWidth};
      });
      assert.equal(source.fit,"contain",post);
      assert.ok(source.width > 0 && Math.abs(source.height - source.width * Math.min(source.ratio,1.25)) <= 1,
        post + " feed should respect the source up to 4:5");
      // Playwright may recenter a tall target during click. Measure the
      // position actually seen by the site at activation.
      await feed.evaluate(img => {
        img.addEventListener("click", () => { window.scrollAtClick = scrollY; }, {once:true});
      });
      await feed.click();
      const y = await page.evaluate(() => window.scrollAtClick);
      const detail = page.locator('#root[data-page="post"] ' + selector);
      await waitForImage("post");
      const full = await detail.evaluate(async img => {
        await img.decode();
        const box = img.parentElement.getBoundingClientRect();
        const rect = img.getBoundingClientRect();
        const bars = [".top",".bottom"].map(s => document.querySelector(s).getBoundingClientRect().height);
        return {url:img.currentSrc, fit:getComputedStyle(img).objectFit, ratio:rect.height / rect.width,
          visible:rect.left >= box.left && rect.right <= box.right && rect.top >= box.top &&
            rect.bottom <= box.bottom && rect.top >= bars[0] && rect.bottom <= innerHeight - bars[1] &&
            document.documentElement.scrollWidth <= innerWidth};
      });
      assert.equal(full.url,source.url);
      assert.equal(full.fit,"contain",post);
      assert.ok(full.visible && Math.abs(full.ratio - source.ratio) < 0.001,post + " detail must fit the entire image");
      if (tallPhotos.has(id)) {
        const expand = page.locator("[data-act=expand]");
        await expand.click();
        const zoom = page.locator("dialog .full-preview");
        await zoom.waitFor();
        assert.equal(await zoom.evaluate(async img => {
          await img.decode();
          return getComputedStyle(img).objectFit === "contain" && img.currentSrc;
        }), source.url);
        await page.keyboard.press("Escape");
        assert.ok(await expand.evaluate(el => el === document.activeElement));
      }
      await page.locator("[data-act=back]").click();
      await feed.waitFor();
      await waitForImage("home");
      await feed.evaluate(img => img.decode());
      assert.ok(await feed.evaluate(img => img.parentElement === document.activeElement),post);
      assert.ok(Math.abs(await page.evaluate(() => scrollY) - y) <= 2,post + " scroll restoration");
    }
    console.log("Weave",viewport.width,"square control and all 20 portrait posts, 3:4 and 9:16 feed and uncropped detail");
  }
  await page.setViewportSize(initial);
}
