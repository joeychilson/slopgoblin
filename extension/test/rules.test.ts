// What's hidden and what's never sent. Exempt posts are never asked about or hidden, sure things
// are never asked about, and no setting change asks again about a post already answered.

import { describe, expect, test } from "bun:test";
import { CUTS, FILTER_VERSION, GROUP_IDS, type Account, type Group, type Odds, type Post } from "../src/filter";
import { adHidden, covers, judge, mayAsk, type Reader } from "../src/rules";
import { DEFAULTS, type Settings } from "../src/store";

const account = (handle: string, extra: Partial<Account> = {}): Account => ({ id: `id-${handle}`, handle, name: handle, bio: "", blue: false, youFollow: false, ...extra });
const post = (extra: Partial<Post> = {}): Post => ({
  id: "1500",
  author: account("Stranger_Danger"),
  createdAt: "2026-12-10T00:00:00.000Z",
  text: "You won't believe what happened next.",
  media: [],
  paidPromotion: false,
  aiMedia: false,
  sensitive: false,
  promoted: false,
  counts: { views: 10, likes: 1, replies: 0, reposts: 0, quotes: 0 },
  ...extra,
});
const reader = (settings: Partial<Settings> = {}, letThrough: string[] = []): Reader => ({
  settings: { ...DEFAULTS, ...settings },
  letThrough: new Set(letThrough),
  viewer: { id: "id-me", handle: "Me_Myself" },
});
const JUNK: Odds = { ragebait: 0.97, fine: 0.03 };
const HOME = "/home";
const neverTouched = (p: Post, r: Reader, path = HOME) => {
  expect(mayAsk(p, r, path, false)).toBe(false);
  expect(judge(p, r, path, JUNK)?.verdict.hide ?? false).toBe(false);
};

describe("exempt: never asked about, never hidden", () => {
  const cases: [string, Post, Reader][] = [
    ["the reader's own post, by id", post({ author: account("renamed", { id: "id-me" }) }), reader()],
    ["the reader's own post, by handle in any case", post({ author: account("me_myself", { id: "" }) }), reader()],
    ["an author the reader follows", post({ author: account("pal", { youFollow: true }) }), reader()],
    ["a repost by someone the reader follows", post({ repostedBy: account("pal", { youFollow: true }) }), reader()],
    ["an Always show author, in any case", post({ author: account("Tea_Lover") }), reader({ trusted: ["tea_lover"] })],
    ["a post let through", post(), reader({}, ["1500"])],
    ["anything while filtering is off", post(), reader({ enabled: false })],
  ];
  for (const [name, p, r] of cases) test(name, () => neverTouched(p, r));

  test("a sure thing by an exempt author isn't hidden either", () => {
    neverTouched(post({ promoted: true, author: account("pal", { youFollow: true }) }), reader());
  });

  test("an ad drawn without its data is exempt by its author's handle", () => {
    expect(adHidden("shiny_widgets", reader())).toBe(true);
    expect(adHidden(undefined, reader())).toBe(true);
    expect(adHidden("shiny_widgets", reader({ trusted: ["shiny_widgets"] }))).toBe(false);
    expect(adHidden("me_myself", reader())).toBe(false);
    expect(adHidden("shiny_widgets", reader({ enabled: false }))).toBe(false);
    expect(adHidden("shiny_widgets", reader({ groups: { ...DEFAULTS.groups, ads: false } }))).toBe(false);
  });
});

describe("scope", () => {
  for (const path of ["/stranger_danger", "/stranger_danger/with_replies", "/i/bookmarks", "/i/lists/123", "/notifications", "/messages", "/settings/account", "/i/communities/1", "/homepage", "/searchlight", "/explore_daily"]) {
    test(`nothing on ${path}`, () => neverTouched(post(), reader(), path));
  }
  for (const path of ["/home", "/search?q=tea", "/search", "/explore", "/explore/tabs/for-you", "/i/trending/1", "/hashtag/tea", "/i/nba", "/i/nfl/game/1"]) {
    test(`judged on ${path}`, () => {
      expect(mayAsk(post(), reader(), path, false)).toBe(true);
      expect(judge(post(), reader(), path, JUNK)?.verdict.hide).toBe(true);
    });
  }

  test("on a status page, only replies after the opened post, compared as BigInt", () => {
    // Both ids are the same Number; only BigInt tells them apart.
    const opened = "9007199254740992";
    const path = `/stranger_danger/status/${opened}`;
    expect(Number("9007199254740993")).toBe(Number(opened));
    expect(mayAsk(post({ id: "9007199254740993" }), reader(), path, false)).toBe(true);
    neverTouched(post({ id: opened }), reader(), path);
    neverTouched(post({ id: "9007199254740991" }), reader(), path);
    // An ad between the replies is often older than the post. The opened post is left alone, ad or not.
    expect(judge(post({ id: "9007199254740991", promoted: true }), reader(), path, undefined)).toMatchObject({ sure: "sponsored", verdict: { hide: true } });
    neverTouched(post({ id: opened, promoted: true }), reader(), path);
    neverTouched(post({ id: "9007199254740991", promoted: true }), reader(), "/stranger_danger");
  });
});

describe("sure things", () => {
  const sure: [string, Partial<Post>, string][] = [
    ["promoted", { promoted: true }, "sponsored"],
    ["a betting brand's own account", { author: account("draftkings") }, "gambling"],
  ];
  for (const [name, extra, kind] of sure) {
    test(`${name}: hidden as ${kind} without asking`, () => {
      const p = post(extra);
      expect(mayAsk(p, reader(), HOME, false)).toBe(false);
      expect(judge(p, reader(), HOME, undefined)).toMatchObject({ sure: kind, verdict: { hide: true, kind } });
    });
  }
});

test("a reply is held to stricter proof than a post in the feed", () => {
  const odds: Odds = { vague: 0.46, fine: 0.54 };
  expect(judge(post({ id: "9007199254740994" }), reader(), HOME, odds)?.verdict.hide).toBe(true);
  expect(judge(post({ id: "9007199254740994" }), reader(), "/stranger_danger/status/9007199254740993", odds)?.verdict.hide).toBe(false);
});

test("nothing is asked when every group is off", () => {
  const groups = Object.fromEntries(GROUP_IDS.map((g) => [g, false])) as Record<Group, boolean>;
  expect(mayAsk(post(), reader({ groups }), HOME, false)).toBe(false);
  expect(judge(post(), reader({ groups }), HOME, JUNK)?.verdict.hide).toBe(false);
});

test("a cached answer holds only for this wording, and while the post has gained no context", () => {
  const quote = 1, parent = 2;
  const cached = { context: quote, version: FILTER_VERSION };
  expect(covers(cached, quote)).toBe(true);
  expect(covers(cached, 0)).toBe(true);
  expect(covers(cached, quote | parent)).toBe(false);
  expect(covers({ ...cached, version: FILTER_VERSION - 1 }, quote)).toBe(false);
  expect(covers(undefined, 0)).toBe(false);
});

test("a stricter setting hides everything a looser one does", () => {
  for (const { relaxed, balanced, strict } of Object.values(CUTS)) expect([strict, balanced, relaxed]).toEqual([strict, balanced, relaxed].sort());
});
