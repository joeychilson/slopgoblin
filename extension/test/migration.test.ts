// v0.1–v0.4 storage in, today's shapes out. A Chrome Web Store update must never lose the key, a
// setting, a let-through or an "Always show" handle.

import { beforeEach, describe, expect, test } from "bun:test";
import { loadLetThrough, loadSettings, migrate, readSettings, type Settings } from "../src/store";
import { fakeChrome, install, type FakeChrome } from "./chrome";

const ALL_ON = { ads: true, gambling: true, grifts: true, bait: true, ragebait: true, ai: true, misleading: true, recycled: true, fakes: true, nsfw: true };
const KEY = "AIzaFAKE-0000-made-up-key";

// What v0.4 left on a device, and what it must become.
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
const migrated = {
  settings: {
    enabled: true,
    strictness: "strict",
    groups: { ...ALL_ON, ragebait: false, ai: false, ads: false, nsfw: false },
    trusted: ["tea_lover", "coffee_fan"],
  } satisfies Settings as Settings,
  letThrough: { "111": 1_000, "222": 2_000 },
};

let fake: FakeChrome;
const start = (initial: Parameters<typeof fakeChrome>[0]) => {
  fake = fakeChrome(structuredClone(initial));
  install(fake);
};
beforeEach(() => start(v04));

describe("settings", () => {
  test("v0.4: a group is off only if every one of its sources was false", async () => {
    await migrate();
    expect(fake.data.sync).toEqual({ settings: migrated.settings });
  });

  test("v0.3, without made_with_ai: a missing source counts as on", async () => {
    start({ sync: { settings: { strictness: "relaxed", categories: { ai_slop: false, clickbait: false, engagement_bait: false, reply_spam: false }, hideMode: "remove", peek: true, trusted: [] } } });
    await migrate();
    expect(fake.data.sync.settings).toEqual({ enabled: true, strictness: "relaxed", groups: { ...ALL_ON, bait: false }, trusted: [] });
  });

  test("v0.1: invalid values take the defaults, unknown keys go", async () => {
    start({ sync: { settings: { enabled: "yes", strictness: "aggressive", hideMode: "collapse", trusted: "not a list", extra: 1 } } });
    await migrate();
    expect(fake.data.sync.settings).toEqual({ enabled: true, strictness: "balanced", groups: ALL_ON, trusted: [] });
  });

  test("today's groups win over leftover categories", async () => {
    start({ sync: { settings: { enabled: false, groups: { nsfw: false, ai: "no" }, categories: { ragebait: false } } } });
    await migrate();
    expect(fake.data.sync.settings).toEqual({ enabled: false, strictness: "balanced", groups: { ...ALL_ON, nsfw: false }, trusted: [] });
  });

  test("every reader sees the migrated values before the worker rewrites them", async () => {
    expect(await loadSettings()).toEqual(migrated.settings);
    expect(await loadLetThrough()).toEqual(migrated.letThrough);
    expect(readSettings(v04.sync.settings)).toEqual(migrated.settings);
  });

  test("a fresh install writes nothing", async () => {
    start({});
    await migrate();
    expect(fake.writes).toEqual([]);
  });
});

describe("let-throughs", () => {
  test("x: ids become bare ids; ads and non-numeric times are dropped; the rest stays", async () => {
    await migrate();
    expect(fake.data.local).toEqual({ apiKey: KEY, letThrough: migrated.letThrough, usage: v04.local.usage, siteTheme: "dim" });
  });

  test("merges with an existing letThrough, keeping the later time", async () => {
    start({ local: { letThrough: { "111": 5_000, "999": 10 }, notSlop: { "x:111": 1_000, "x:999": 20, "x:555": 30 } } });
    await migrate();
    expect(fake.data.local).toEqual({ letThrough: { "111": 5_000, "999": 20, "555": 30 } });
  });

  test("keeps the newest 1,000 by time", async () => {
    const notSlop = Object.fromEntries(Array.from({ length: 1_500 }, (_, i) => [`x:${10_000 + i}`, (i * 7919) % 1_500]));
    start({ local: { notSlop } });
    await migrate();
    const kept = fake.data.local.letThrough as Record<string, number>;
    expect(Object.keys(kept)).toHaveLength(1_000);
    expect(Math.min(...Object.values(kept))).toBe(500);
  });
});

describe("running it", () => {
  test("twice gives the same result, and the second run writes nothing", async () => {
    await migrate();
    const once = structuredClone(fake.data);
    const writes = fake.writes.length;
    await migrate();
    expect(fake.data).toEqual(once);
    expect(fake.writes).toHaveLength(writes);
  });

  test("letThrough is written before notSlop is removed", async () => {
    await migrate();
    const at = (op: string, key: string) => fake.writes.findIndex((w) => w.op === op && key in (w.value as object));
    expect(at("set", "letThrough")).toBeGreaterThanOrEqual(0);
    expect(at("set", "letThrough")).toBeLessThan(at("remove", "notSlop"));
  });

  for (const [when, stop] of [
    ["before the settings are written", (w: { area: string }) => w.area === "sync"],
    ["after letThrough is written, before notSlop is removed", (w: { op: string }) => w.op === "remove"],
    ["before letThrough is written", (w: { area: string; op: string }) => w.area === "local" && w.op === "set"],
  ] as const) {
    test(`stopped ${when}, a rerun finishes the job and nothing is lost`, async () => {
      fake.stopBefore(stop);
      await expect(migrate()).rejects.toThrow("stopped");
      expect(await loadSettings()).toEqual(migrated.settings);
      expect(await loadLetThrough()).toEqual(migrated.letThrough);
      expect(fake.data.local.apiKey).toBe(KEY);
      await migrate();
      expect(fake.data.sync).toEqual({ settings: migrated.settings });
      expect(fake.data.local).toEqual({ apiKey: KEY, letThrough: migrated.letThrough, usage: v04.local.usage, siteTheme: "dim" });
    });
  }

  test("never clears an area, and only ever removes notSlop", async () => {
    await migrate();
    // clear() throws in the fake, so reaching here means it was never called.
    expect(fake.writes.filter((w) => w.op === "remove").map((w) => Object.keys(w.value as object))).toEqual([["notSlop"]]);
  });
});
