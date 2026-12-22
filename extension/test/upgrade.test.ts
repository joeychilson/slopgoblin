// v0.1–v0.4 storage in, today's shapes out. A Chrome Web Store update must never lose the key, a
// setting, a let-through or an "Always show" handle.

import { beforeEach, expect, test } from "bun:test";
import { letThrough, loadLetThrough, loadSettings, readLetThrough, readSettings, trust } from "../src/store";
import { fakeChrome, install, type FakeChrome } from "./chrome";

const ALL_ON = { ads: true, gambling: true, grifts: true, bait: true, ragebait: true, ai: true, misleading: true, recycled: true, fakes: true, nsfw: true };
const KEY = "AIzaFAKE-0000-made-up-key";

// What v0.4 left on a device, and how it reads today.
const v04 = {
  sync: {
    settings: {
      enabled: true,
      strictness: "strict",
      categories: { ragebait: false, ai_slop: false, made_with_ai: false, clickbait: false, engagement_bait: true, reply_spam: false, nsfw: false, grift: true, ad: false },
      trusted: ["@Tea_Lover", "tea_lover", "COFFEE_fan", "has space", "dots.dots", "", 7, null, "@@double"],
      trustFollowing: false,
    },
  },
  local: {
    apiKey: KEY,
    notSlop: { "x:111": 1_000, "x:222": 2_000, "x:ad:shiny_widgets:12:buy widgets": 3_000, "x:333": "yesterday", "y:444": 4_000 },
    usage: { month: "2026-12", posts: 12, tokens: 23_000 },
    siteTheme: "dim",
  },
};
const settings = { enabled: true, strictness: "strict" as const, groups: { ...ALL_ON, ragebait: false, ai: false, ads: false, nsfw: false }, trusted: ["tea_lover", "coffee_fan"] };

let fake: FakeChrome;
beforeEach(() => install((fake = fakeChrome(structuredClone(v04)))));

test("v0.4 reads in today's shape, and reading writes nothing", async () => {
  expect(await loadSettings()).toEqual(settings);
  expect(await loadLetThrough()).toEqual({ "111": 1_000, "222": 2_000 });
  expect(fake.writes).toEqual([]);
});

test("a change saves all of it in today's shape", async () => {
  await trust("New_Friend", true);
  expect(fake.data.sync).toEqual({ settings: { ...settings, trusted: ["tea_lover", "coffee_fan", "new_friend"] } });
  await letThrough("111", false);
  expect(fake.data.local).toEqual({ apiKey: KEY, letThrough: { "222": 2_000 }, usage: v04.local.usage, siteTheme: "dim" });
});

test("stopped before the old let-throughs are removed, none are lost", async () => {
  fake.stopBefore((w) => w.op === "remove");
  await expect(letThrough("999", true)).rejects.toThrow("stopped");
  expect(Object.keys(await loadLetThrough()).sort()).toEqual(["111", "222", "999"]);
});

test("older and broken settings take defaults for what's missing or invalid", () => {
  // v0.3 had no made_with_ai: a missing source counts as on.
  expect(readSettings({ strictness: "relaxed", categories: { ai_slop: false, clickbait: false, engagement_bait: false, reply_spam: false }, hideMode: "remove", trusted: [] })).toEqual({ enabled: true, strictness: "relaxed", groups: { ...ALL_ON, bait: false }, trusted: [] });
  expect(readSettings({ enabled: "yes", strictness: "aggressive", hideMode: "collapse", trusted: "not a list" })).toEqual({ enabled: true, strictness: "balanced", groups: ALL_ON, trusted: [] });
  expect(readSettings({ enabled: false, groups: { nsfw: false, ai: "no" }, categories: { ragebait: false } })).toEqual({ enabled: false, strictness: "balanced", groups: { ...ALL_ON, nsfw: false }, trusted: [] });
});

test("let-throughs keep the later time, and the newest 1,000", () => {
  expect(readLetThrough({ "111": 5_000, "999": 10 }, { "x:111": 1_000, "x:999": 20, "x:555": 30 })).toEqual({ "111": 5_000, "999": 20, "555": 30 });
  const kept = readLetThrough({}, Object.fromEntries(Array.from({ length: 1_500 }, (_, i) => [`x:${10_000 + i}`, (i * 7919) % 1_500])));
  expect(Object.keys(kept)).toHaveLength(1_000);
  expect(Math.min(...Object.values(kept))).toBe(500);
});
