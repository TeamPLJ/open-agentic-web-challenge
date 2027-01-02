import type { Site, Versioned } from "../../platform/common.ts";
import type { Access } from "./bound-read.ts";

// One investigation, in memory only. These marks may suppress repeated work
// on a freshly validated page. They can never supply evidence or a result.
export function completedChecks(basis: (site: Site) => { key: string; signal: AbortSignal } | undefined) {
  type Period = {
    owner: string; previous: Set<string>; finished: Set<string>;
    matches: Set<string>; counts: { checked: number; matches: number };
    confirmed?: Map<string, string>;
    key?: string; reuse?: AbortSignal; lifetime: AbortController;
  };
  const periods = new Map<Site, Period>();
  const salt = crypto.randomUUID();
  function forget(site: Site) {
    periods.get(site)?.lifetime.abort();
    periods.delete(site);
  }
  function reset(period: Period) {
    period.lifetime.abort();
    period.lifetime = new AbortController();
    period.reuse = period.confirmed = period.key = undefined;
    period.previous.clear();
    period.finished.clear();
    period.matches.clear();
    period.counts = { checked: 0, matches: 0 };
  }
  async function mark(site: Site, { service, postId, version }: Versioned) {
    const bytes = new TextEncoder().encode(JSON.stringify([salt, site, service, postId, version]));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return String.fromCharCode(...new Uint8Array(digest));
  }
  function start(site: Site, { context, signal, scope }: Access) {
    const { tab, caseId, person, origin, account, space, expires } = context;
    const owner = JSON.stringify([tab, caseId, person, origin, account, space, scope]);
    const prior = periods.get(site);
    const period: Period = prior?.owner === owner ? prior :
      { owner, lifetime: new AbortController(), previous: new Set(), finished: new Set(), matches: new Set(),
        counts: { checked: 0, matches: 0 } };
    periods.set(site, period);
    signal.addEventListener("abort", () => {
      if (periods.get(site) !== period) return;
      if (Date.now() < expires) return forget(site);
      // Keep only counts and salted marks across grants, never locations.
      period.confirmed = undefined;
      period.reuse = undefined;
      for (const id of period.finished) {
        period.previous.add(id);
        period.counts.checked++;
        if (period.matches.has(id)) period.counts.matches++;
      }
      period.finished.clear();
    }, { once: true });
  }
  async function complete(site: Site, row: Versioned, matched: boolean, current: () => boolean) {
    const period = periods.get(site);
    if (!period) return;
    const active = basis(site);
    if (!active) return;
    const id = await mark(site, row);
    if (!current() || periods.get(site) !== period || active.signal.aborted) return;
    if ((period.key && period.key !== active.key) || period.reuse?.aborted) reset(period);
    period.key = active.key;
    if (period.previous.has(id) || period.finished.has(id)) return;
    period.finished.add(id);
    if (matched) period.matches.add(id);
  }
  async function exclusions(site: Site, posts: Versioned[]) {
    const period = periods.get(site);
    if (!period?.previous.size) return;
    const active = basis(site);
    if (!active || active.key !== period.key || period.reuse?.aborted) {
      reset(period);
      return;
    }
    const reuse = period.reuse ??= AbortSignal.any([active.signal, period.lifetime.signal]);
    const ids = await Promise.all(posts.map(post => mark(site, post)));
    if (periods.get(site) !== period || reuse.aborted) return;
    // Only freshly listed locations are displayable. A historical match
    // cannot create a candidate or become evidence in the current grant.
    const skipped = new Map<string, number | undefined>();
    posts.forEach((post, i) => {
      if (period.previous.has(ids[i])) skipped.set(post.service + "/" + post.postId,
        period.matches.has(ids[i]) ? post.version : undefined);
    });
    // A well-formed page may still fail admission (e.g. a repeated cursor).
    // Only accepted pages replace the expired summary, one location at a time.
    function admit() {
      if (!period || periods.get(site) !== period) return;
      const confirmed = period.confirmed ??= new Map();
      posts.forEach((post, i) => {
        const target = post.service + "/" + post.postId;
        if (skipped.has(target)) confirmed.set(target, ids[i]);
        else confirmed.delete(target);
      });
      let matches = 0;
      for (const id of confirmed.values()) if (period.matches.has(id)) matches++;
      period.counts = { checked: confirmed.size, matches };
    }
    return { skipped, reuse, admit };
  }
  function previous(site: Site) {
    const period = periods.get(site);
    if (period?.counts.checked && !period.reuse?.aborted) return { ...period.counts, ...(period.confirmed && { listed: true }) };
  }
  return { start, complete, exclusions, previous, hasHistory: (site: Site) => !!periods.get(site)?.previous.size,
    forget, clear: () => { for (const site of periods.keys()) forget(site); } };
}
