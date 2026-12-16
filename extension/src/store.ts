// What's stored and where, how v0.4's storage reads today, and the messages between the
// extension's parts.
//
//   sync     settings
//   local    apiKey (only here, ever), letThrough, usage, siteTheme
//   session  status, checked: the worker writes both. seenAt: when the popup last opened.
//            Chrome clears session storage when it quits.
//   IndexedDB "answers" in the worker: odds by post id, pruned 30 days after last seen

import { CUTS, GROUP_IDS, type Group, type Input, type Kind, type Odds, type Place, type Strictness } from "./filter";
import type { Theme } from "./x";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export interface Settings {
  enabled: boolean;
  strictness: Strictness;
  groups: Record<Group, boolean>;
  /** "Always show" handles: lowercase, without "@". */
  trusted: string[];
}

// v0.4's categories, by the group each became. Gambling, misleading, recycled and fakes are new.
const V04_SOURCES: Partial<Record<Group, string[]>> = {
  ragebait: ["ragebait"],
  ai: ["ai_slop", "made_with_ai"],
  bait: ["clickbait", "engagement_bait", "reply_spam"],
  grifts: ["grift"],
  ads: ["ad"],
  nsfw: ["nsfw"],
};

/**
 * Stored settings of any version, v0.1 on, in today's shape, with defaults for what's missing.
 * Every context reads through this, so all of them see migrated values before the worker
 * rewrites them. A group carried over from v0.4 is off only if every one of its sources was.
 */
export function readSettings(raw: unknown): Settings {
  const s = isObj(raw) ? raw : {};
  const stored = isObj(s.groups) ? s.groups : undefined;
  const categories = isObj(s.categories) ? s.categories : {};
  const groups = {} as Record<Group, boolean>;
  for (const g of GROUP_IDS) {
    const sources = V04_SOURCES[g] ?? [];
    groups[g] = stored ? stored[g] !== false : !(sources.length && sources.every((c) => categories[c] === false));
  }
  const handles = (Array.isArray(s.trusted) ? s.trusted : []).flatMap((h) => (typeof h === "string" ? [h.replace(/^@/, "").toLowerCase()] : []));
  return {
    enabled: typeof s.enabled === "boolean" ? s.enabled : true,
    strictness: typeof s.strictness === "string" && Object.hasOwn(CUTS.feed, s.strictness) ? (s.strictness as Strictness) : "balanced",
    groups,
    trusted: [...new Set(handles.filter((h) => /^\w+$/.test(h)))],
  };
}

export const DEFAULTS = readSettings(undefined);

export async function loadSettings() {
  return readSettings((await chrome.storage.sync.get("settings")).settings);
}

export async function updateSettings(change: (s: Settings) => Partial<Settings>) {
  const s = await loadSettings();
  await chrome.storage.sync.set({ settings: { ...s, ...change(s) } });
}

export function trusting(trusted: string[], handle: string, on: boolean) {
  const h = handle.toLowerCase();
  return on ? [...new Set([...trusted, h])] : trusted.filter((t) => t !== h);
}

export const trust = (handle: string, on: boolean) => updateSettings(({ trusted }) => ({ trusted: trusting(trusted, handle, on) }));

const LET_THROUGH_CAP = 1000;

/** Post id → when it was let through. v0.4's `notSlop` ids read as bare X ids; its id-less ads are dropped. */
export function readLetThrough(letThrough: unknown, notSlop: unknown): Record<string, number> {
  const all: Record<string, number> = {};
  const add = (id: string, at: unknown) => {
    if (typeof at === "number" && Number.isFinite(at) && /^\d+$/.test(id) && !(all[id]! >= at)) all[id] = at;
  };
  if (isObj(notSlop)) for (const [k, at] of Object.entries(notSlop)) add(/^x:(\d+)$/.exec(k)?.[1] ?? "", at);
  if (isObj(letThrough)) for (const [id, at] of Object.entries(letThrough)) add(id, at);
  const newest = Object.entries(all).sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(newest.slice(0, LET_THROUGH_CAP));
}

export async function loadLetThrough() {
  const { letThrough, notSlop } = await chrome.storage.local.get(["letThrough", "notSlop"]);
  return readLetThrough(letThrough, notSlop);
}

export async function letThrough(id: string, on: boolean) {
  const all = await loadLetThrough();
  if (on) all[id] = Date.now();
  else delete all[id];
  await chrome.storage.local.set({ letThrough: readLetThrough(all, undefined) });
}

/**
 * Rewrites v0.4's storage in today's shape. Idempotent and safe to interrupt: nothing is removed
 * before its replacement is written, so a rerun finishes the job. Never clears an area.
 */
export async function migrate() {
  const { settings } = await chrome.storage.sync.get("settings");
  if (settings !== undefined && JSON.stringify(settings) !== JSON.stringify(readSettings(settings))) {
    await chrome.storage.sync.set({ settings: readSettings(settings) });
  }
  const { letThrough, notSlop } = await chrome.storage.local.get(["letThrough", "notSlop"]);
  if (notSlop !== undefined) {
    await chrome.storage.local.set({ letThrough: readLetThrough(letThrough, notSlop) });
    await chrome.storage.local.remove("notSlop");
  }
}

// The key, readable by the worker and the popup only. Content scripts never import these.

export const getKey = async (): Promise<string | undefined> => {
  const { apiKey } = await chrome.storage.local.get("apiKey");
  return typeof apiKey === "string" && apiKey ? apiKey : undefined;
};
export const setKey = (key: string) => chrome.storage.local.set({ apiKey: key });
export const removeKey = () => chrome.storage.local.remove("apiKey");

// Usage, counted per UTC month

export function readUsage(raw: unknown) {
  const month = new Date().toISOString().slice(0, 7);
  const u = isObj(raw) && raw.month === month ? raw : {};
  return { month, posts: Number(u.posts) || 0, tokens: Number(u.tokens) || 0 };
}

/** The worker's state the popup shows. It survives the worker being stopped, not Chrome quitting. */
export interface Status {
  /** Google rejected the key twice; its message. Requests stop until a new key is saved. */
  badKey?: string;
  pausedUntil?: number;
  offline?: boolean;
  error?: string;
}

/** A post checked this session, for the popup's list. No more than the popup shows. */
export interface Checked {
  id: string;
  handle: string;
  name: string;
  avatar?: string;
  /** The first 600 characters. */
  text: string;
  odds: Odds;
  /** Set for a sure thing, whose odds are `{ [sure]: 1 }`. */
  sure?: Kind;
  /** Where it was judged. Entries kept through an update from 0.7 have none. */
  place?: Place;
  at: number;
}
export const CHECKED_CAP = 3000;

export type ToWorker =
  | { type: "hello" }
  | { type: "lookup"; posts: { id: string; context: number }[] }
  | { type: "ask"; id: string; input: Input; context: number; priority: number }
  | { type: "cancel"; ids: string[] }
  | { type: "checked"; entries: Checked[] }
  | { type: "let"; id: string; on: boolean }
  | { type: "theme"; theme: Theme }
  | { type: "follow"; handle: string; following: boolean };

export type Hello = { letThrough: string[] };
export type Lookup = Record<string, Odds>;
/** `gaveUp`: try again later. `stopped`: not until the worker says so. `dropped`: cancelled before its turn. */
export type Asked = { odds: Odds } | { gaveUp: true } | { stopped: true } | { dropped: true };

/** To content scripts, from the worker or the popup. */
export type ToTab =
  | { type: "letThrough"; ids: string[] }
  | { type: "retry" }
  | { type: "follow"; handle: string; following: boolean }
  | { type: "ping" }
  | { type: "reveal"; id: string };

export type Ping = { unreadable: boolean };

/** From a content script to the popup, when its answer to `ping` changes. */
export type ToPopup = { type: "unreadable"; value: boolean };
