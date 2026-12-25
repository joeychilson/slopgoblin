// The service worker: requests to Google, at most four at once across all tabs, the answer cache,
// the session's list of checked posts, usage and the badge. It holds no queue: a tab that must
// wait is told how long. Chrome may stop it at any moment: what must survive is in storage.

import { decide, FILTER_VERSION, textOnlyInput, type Input, type Odds } from "./filter";
import { covers, hideable, listed } from "./rules";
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
let status: Status = {};
let checked: Checked[] = [];
let usage = store.readUsage(undefined);

const ready = (async () => {
  const [local, session] = await Promise.all([chrome.storage.local.get("usage"), chrome.storage.session.get(["status", "checked"])]);
  settings = await store.loadSettings();
  letThrough = new Set(Object.keys(await store.loadLetThrough()));
  usage = store.readUsage(local.usage);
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
  for (const k of Object.keys(next) as (keyof Status)[]) if (!next[k]) delete next[k];
  if (JSON.stringify(next) === JSON.stringify(status)) return;
  status = next;
  void chrome.storage.session.set({ status });
}

// Asking Google. Two tabs with the same post share one request.

const flights = new Map<string, Promise<Asked>>();
/** Nothing to do until a new key is saved, when tabs are told to retry. */
const NO_KEY: Asked = { wait: DAY };
const BUSY: Asked = { wait: 250 };
// Google sometimes rejects a good key for a few seconds; only a later request's rejection counts.
let rejectedAt: number | undefined;

async function ask({ id, input, context }: Extract<ToWorker, { type: "ask" }>): Promise<Asked> {
  const cached = (await lookup([{ id, context }]))[id];
  if (cached) return { odds: cached };
  const flight = `${id}:${context}`;
  const running = flights.get(flight);
  if (running) return running;
  if (status.badKey) return NO_KEY;
  const pause = (status.pausedUntil ?? 0) - Date.now();
  if (pause > 0) return { wait: pause };
  // A pause that's over stays set until Google answers, so one request probes before the rest follow.
  if (flights.size >= (status.pausedUntil ? 1 : MAX_IN_FLIGHT)) return BUSY;
  const asked = judge(id, input, context).finally(() => flights.delete(flight));
  flights.set(flight, asked);
  return asked;
}

async function judge(id: string, input: Input, context: number): Promise<Asked> {
  for (let failures = 0; ; ) {
    const key = await store.getKey();
    if (!key) return NO_KEY;
    // Nothing is sent while filtering is off, whatever a tab believes, retries included.
    if (!settings.enabled) return BUSY;
    const sent = Date.now();
    const a = await decide(input, key);
    if (a.kind !== "wait" && (status.pausedUntil ?? 0) < Date.now()) setStatus({ pausedUntil: undefined });
    switch (a.kind) {
      case "judged":
      case "refused": {
        // Google refuses explicit content or worse.
        const odds: Odds = a.kind === "judged" ? a.odds : { nsfw: 1 };
        rejectedAt = undefined;
        setStatus({ offline: undefined, error: undefined });
        usage = store.readUsage(usage);
        usage.posts++;
        usage.tokens += a.tokens;
        void chrome.storage.local.set({ usage });
        await (await answers("readwrite")).put({ id, odds, context, version: FILTER_VERSION, seen: Date.now() } satisfies Answer);
        return { odds };
      }
      case "bad-media":
        if (input.length === 1) return { gaveUp: true };
        input = textOnlyInput(input);
        continue;
      case "wait":
        setStatus({ pausedUntil: Math.max(status.pausedUntil ?? 0, Date.now() + a.ms) });
        return { wait: a.ms };
      case "failed":
        if (a.retry && ++failures < 3) {
          await new Promise((r) => setTimeout(r, failures === 1 ? 1000 : 3000));
          continue;
        }
        setStatus(a.retry ? { offline: true } : { error: a.message });
        return { gaveUp: true };
      case "bad-key":
        if (rejectedAt !== undefined && sent > rejectedAt) {
          setStatus({ badKey: a.message });
          return NO_KEY;
        }
        rejectedAt ??= Date.now();
        return { gaveUp: true };
    }
  }
}

// The session's checked posts that some setting would hide, newest first, and the badge that counts the hidden ones.

function setChecked(next: Checked[]) {
  checked = next;
  updateBadge();
  void chrome.storage.session.set({ checked });
}

function addChecked(entries: Checked[]) {
  // One entry per post, across tabs and within a batch: a later answer updates it in place.
  const byId = new Map(checked.map((e) => [e.id, e]));
  const fresh: Checked[] = [];
  // An empty list is saved too: it tells the popup that posts have been checked.
  let news = !checked.length;
  for (const e of entries) {
    const kept = byId.get(e.id);
    if (kept) Object.assign(kept, { odds: e.odds, sure: e.sure, place: e.place });
    else if (hideable(e)) {
      byId.set(e.id, e);
      fresh.push(e);
    } else continue;
    news = true;
  }
  if (news) setChecked([...fresh.sort((a, b) => b.at - a.at), ...checked].slice(0, store.CHECKED_CAP));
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
      return ask(msg);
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
      if (msg.following) setChecked(checked.filter((e) => e.handle.toLowerCase() !== h));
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

chrome.storage.local.onChanged.addListener(async (changes) => {
  await ready;
  if (changes.apiKey?.newValue) {
    // A new key clears every state the old one left, and tabs retry what's on screen at once.
    rejectedAt = undefined;
    setStatus({ badKey: undefined, offline: undefined, error: undefined, pausedUntil: undefined });
    void broadcast({ type: "retry" });
  }
  if (changes.letThrough) {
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
});
