// The service worker: the migration, the one queue of requests to Google across all tabs, the
// key's state, the answer cache, the session's list of checked posts, usage and the badge.
// Chrome may stop it at any moment: what must survive is in storage, and tabs ask again.

import { decide, FILTER_VERSION, textOnlyInput, type Input, type Odds } from "./filter";
import { anyGroupOn, covers, listed } from "./rules";
import * as store from "./store";
import type { Asked, Checked, Hello, Lookup, Settings, Status, ToTab, ToWorker } from "./store";

const MAX_IN_FLIGHT = 4;
const DAY = 86_400_000;

// Content scripts never touch local storage; this keeps them from reading the key even if one tried.
void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
void chrome.action.setBadgeBackgroundColor({ color: "#ff004d" });
void chrome.action.setBadgeTextColor({ color: "#ffffff" });
chrome.runtime.onInstalled.addListener(() => {
  // v0.4's answers were to a question that no longer applies.
  indexedDB.deleteDatabase("slopgoblin");
});

let settings: Settings = store.DEFAULTS;
let letThrough = new Set<string>();
let hasKey = false;
let status: Status = {};
let checked: Checked[] = [];

const ready = (async () => {
  await store.migrate();
  const [{ settings: s }, local, session] = await Promise.all([
    chrome.storage.sync.get("settings"),
    chrome.storage.local.get(["letThrough", "notSlop"]),
    chrome.storage.session.get(["status", "checked"]),
  ]);
  settings = store.readSettings(s);
  letThrough = new Set(Object.keys(store.readLetThrough(local.letThrough, local.notSlop)));
  hasKey = !!(await store.getKey());
  status = (session.status as Status | undefined) ?? {};
  checked = (session.checked as Checked[] | undefined) ?? [];
  updateBadge();
  void prune();
})();

// The answer cache: odds by post id, what context and filter wording they had, and when the post
// was last seen.

interface Answer {
  id: string;
  odds: Odds;
  context: number;
  version: number;
  seen: number;
}

const db = new Promise<IDBDatabase>((resolve, reject) => {
  const open = indexedDB.open("answers", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("answers", { keyPath: "id" }).createIndex("seen", "seen");
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});

const done = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
const answers = async (mode: IDBTransactionMode) => (await db).transaction("answers", mode).objectStore("answers");

async function lookup(posts: { id: string; context: number }[]): Promise<Lookup> {
  const found: Lookup = {};
  const reading = await answers("readonly");
  const all = await Promise.all(posts.map(async (p) => [p, await done<Answer | undefined>(reading.get(p.id))] as const));
  const now = Date.now();
  const stale = all.flatMap(([p, a]) => (covers(a, p.context) ? ((found[p.id] = a!.odds), a!.seen < now - DAY ? [a!] : []) : []));
  if (stale.length) {
    const s = await answers("readwrite");
    for (const a of stale) s.put({ ...a, seen: now });
  }
  return found;
}

async function prune() {
  const cursor = (await answers("readwrite")).index("seen").openCursor(IDBKeyRange.upperBound(Date.now() - 30 * DAY));
  cursor.onsuccess = () => {
    cursor.result?.delete();
    cursor.result?.continue();
  };
}

// Status, kept in session storage so a restarted worker neither retries a bad key nor ends a pause early.

function setStatus(change: Partial<Status>) {
  const next: Status = { ...status, ...change };
  for (const k of Object.keys(next) as (keyof Status)[]) if (next[k] === undefined || next[k] === false) delete next[k];
  if (JSON.stringify(next) === JSON.stringify(status)) return;
  status = next;
  void chrome.storage.session.set({ status });
}

// The queue: posts on screen first, then by distance below it, at most 4 requests in flight.

interface Job {
  tab: number;
  id: string;
  input: Input;
  context: number;
  priority: number;
  resolve: (r: Asked) => void;
}

const waiting = new Map<string, Job>();
const active = new Map<string, { context: number; waiters: ((r: Asked) => void)[] }>();
let inFlight = 0;
// After a pause, one request probes before the rest follow.
let probing = false;
// Google sometimes rejects a good key for a few seconds; only a later request's rejection counts.
let rejectedAt: number | undefined;
let resumeTimer: ReturnType<typeof setTimeout> | undefined;

const stopped = () => !hasKey || !!status.badKey || !settings.enabled || !anyGroupOn(settings);

function stopAll() {
  for (const job of waiting.values()) job.resolve({ stopped: true });
  waiting.clear();
}

function schedule() {
  if (stopped()) return stopAll();
  const wait = (status.pausedUntil ?? 0) - Date.now();
  if (wait > 0) {
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(schedule, wait);
    return;
  }
  if (status.pausedUntil) {
    setStatus({ pausedUntil: undefined });
    probing = true;
  }
  while (inFlight < (probing ? 1 : MAX_IN_FLIGHT) && waiting.size) {
    let best: [string, Job] | undefined;
    for (const entry of waiting) if (!best || entry[1].priority < best[1].priority) best = entry;
    const job = best![1];
    waiting.delete(best![0]);
    const running = active.get(job.id);
    if (running && (job.context & ~running.context) === 0) {
      running.waiters.push(job.resolve);
      continue;
    }
    const flight = { context: job.context, waiters: [job.resolve] };
    active.set(job.id, flight);
    inFlight++;
    void run(job, flight).finally(() => {
      if (active.get(job.id) === flight) active.delete(job.id);
      inFlight--;
      schedule();
    });
  }
}

function finish(flight: { waiters: ((r: Asked) => void)[] }, r: Asked) {
  for (const resolve of flight.waiters) resolve(r);
  flight.waiters.length = 0;
}

async function run(job: Job, flight: { context: number; waiters: ((r: Asked) => void)[] }) {
  let input = job.input;
  for (let failures = 0; ; ) {
    const key = await store.getKey();
    if (!key) return finish(flight, { stopped: true });
    const sent = Date.now();
    const a = await decide(input, key);
    if (a.kind !== "wait") probing = false;
    switch (a.kind) {
      case "judged":
      case "refused": {
        // Google refuses explicit content or worse.
        const odds: Odds = a.kind === "judged" ? a.odds : { nsfw: 1 };
        rejectedAt = undefined;
        setStatus({ offline: undefined, error: undefined });
        countUsage(a.tokens);
        await (await answers("readwrite")).put({ id: job.id, odds, context: job.context, version: FILTER_VERSION, seen: Date.now() } satisfies Answer);
        return finish(flight, { odds });
      }
      case "bad-media":
        if (input.length === 1) return finish(flight, { gaveUp: true });
        input = textOnlyInput(input);
        continue;
      case "wait":
        setStatus({ pausedUntil: Math.max(status.pausedUntil ?? 0, Date.now() + a.ms) });
        // Requeue the original job and any deduplicated waiters.
        waiting.set(`${job.tab}:${job.id}`, {
          ...job,
          resolve: (r) => finish(flight, r),
        });
        return;
      case "failed":
        if (!a.retry) {
          setStatus({ error: a.message });
          return finish(flight, { gaveUp: true });
        }
        if (++failures === 3) {
          setStatus({ offline: true });
          return finish(flight, { gaveUp: true });
        }
        await new Promise((r) => setTimeout(r, failures === 1 ? 1000 : 3000));
        continue;
      case "bad-key":
        if (rejectedAt !== undefined && sent > rejectedAt) {
          setStatus({ badKey: a.message });
          stopAll();
          return finish(flight, { stopped: true });
        }
        rejectedAt ??= Date.now();
        return finish(flight, { gaveUp: true });
    }
  }
}

async function ask(tab: number, msg: Extract<ToWorker, { type: "ask" }>): Promise<Asked> {
  const cached = (await lookup([msg]))[msg.id];
  if (cached) return { odds: cached };
  if (stopped()) return { stopped: true };
  return new Promise((resolve) => {
    const running = active.get(msg.id);
    if (running && (msg.context & ~running.context) === 0) {
      running.waiters.push(resolve);
      return;
    }
    const key = `${tab}:${msg.id}`;
    waiting.get(key)?.resolve({ dropped: true });
    waiting.set(key, { tab, id: msg.id, input: msg.input, context: msg.context, priority: msg.priority, resolve });
    schedule();
  });
}

// Usage for the current UTC month, written at most once a second.

let unwritten = { posts: 0, tokens: 0 };
let usageTimer: ReturnType<typeof setTimeout> | undefined;

function countUsage(tokens: number) {
  unwritten.posts++;
  unwritten.tokens += tokens;
  usageTimer ??= setTimeout(async () => {
    usageTimer = undefined;
    const add = unwritten;
    unwritten = { posts: 0, tokens: 0 };
    const u = store.readUsage((await chrome.storage.local.get("usage")).usage);
    await chrome.storage.local.set({ usage: { month: u.month, posts: u.posts + add.posts, tokens: u.tokens + add.tokens } });
  }, 1000);
}

// The session's checked posts, newest first, and the badge that counts the hidden ones.

let checkedTimer: ReturnType<typeof setTimeout> | undefined;

function saveChecked() {
  updateBadge();
  checkedTimer ??= setTimeout(() => {
    checkedTimer = undefined;
    void chrome.storage.session.set({ checked });
  }, 250);
}

function addChecked(entries: Checked[]) {
  // One entry per post, across tabs and within a batch: a later answer updates it in place.
  const byId = new Map(checked.map((e) => [e.id, e]));
  const fresh: Checked[] = [];
  for (const e of entries) {
    const kept = byId.get(e.id);
    if (kept) Object.assign(kept, { odds: e.odds, sure: e.sure, place: e.place });
    else {
      byId.set(e.id, e);
      fresh.push(e);
    }
  }
  checked = [...fresh.sort((a, b) => b.at - a.at), ...checked].slice(0, store.CHECKED_CAP);
  saveChecked();
}

function updateBadge() {
  const n = checked.filter((e) => listed(e, settings, letThrough)).length;
  void chrome.action.setBadgeText({ text: n > 99 ? "99+" : n ? String(n) : "" });
  void chrome.action.setTitle({ title: n ? `Slop Goblin: ${n} hidden lately` : "Slop Goblin" });
}

async function broadcast(msg: ToTab, except?: number) {
  for (const tab of await chrome.tabs.query({ url: "https://x.com/*" })) {
    if (tab.id !== undefined && tab.id !== except) chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
  }
}

async function handle(msg: ToWorker, tab: number): Promise<unknown> {
  await ready;
  switch (msg.type) {
    case "hello":
      return { letThrough: [...letThrough] } satisfies Hello;
    case "lookup":
      return lookup(msg.posts);
    case "ask":
      return ask(tab, msg);
    case "cancel":
      for (const id of msg.ids) {
        waiting.get(`${tab}:${id}`)?.resolve({ dropped: true });
        waiting.delete(`${tab}:${id}`);
      }
      return;
    case "checked":
      return addChecked(msg.entries);
    case "let":
      return store.letThrough(msg.id, msg.on);
    case "theme": {
      const { siteTheme } = await chrome.storage.local.get("siteTheme");
      if (siteTheme !== msg.theme) await chrome.storage.local.set({ siteTheme: msg.theme });
      return;
    }
    case "follow": {
      const h = msg.handle.toLowerCase();
      if (msg.following) {
        checked = checked.filter((e) => e.handle.toLowerCase() !== h);
        saveChecked();
      }
      return broadcast(msg, tab);
    }
  }
}

chrome.runtime.onMessage.addListener((msg: ToWorker, sender, reply) => {
  // Only content scripts talk to the worker; the popup uses storage directly.
  const tab = sender.tab?.id;
  if (tab === undefined) return;
  handle(msg, tab).then(reply, () => reply(undefined));
  return true;
});

chrome.tabs.onRemoved.addListener((tab) => {
  for (const [key, job] of waiting) if (job.tab === tab) waiting.delete(key);
});

chrome.storage.local.onChanged.addListener(async (changes) => {
  await ready;
  if (changes.apiKey) {
    hasKey = !!changes.apiKey.newValue;
    if (hasKey) {
      // A new key clears every state the old one left, and tabs retry what's on screen at once.
      rejectedAt = undefined;
      probing = false;
      setStatus({ badKey: undefined, offline: undefined, error: undefined, pausedUntil: undefined });
      void broadcast({ type: "retry" });
    }
    schedule();
  }
  if (changes.letThrough || changes.notSlop) {
    letThrough = new Set(Object.keys(await store.loadLetThrough()));
    updateBadge();
    void broadcast({ type: "letThrough", ids: [...letThrough] });
  }
});

chrome.storage.sync.onChanged.addListener(async (changes) => {
  if (!changes.settings) return;
  await ready;
  settings = store.readSettings(changes.settings.newValue);
  updateBadge();
  schedule();
});
