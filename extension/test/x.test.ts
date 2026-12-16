// X's GraphQL, read into posts. The fixtures are synthetic, in X's shapes, with made-up accounts.
// The eval's cached answers depend on these rules, byte for byte.

import { describe, expect, test } from "bun:test";
import { buildInput, type Post } from "../src/filter";
import { contextOf, embedded, joinParents, mergePost, readFollow, readPosts, wanted } from "../src/x";

const load = async (name: string) => Bun.file(`${import.meta.dir}/fixtures/${name}`).text();
const home = new Map(readPosts(await load("home.json")).map((p) => [p.id, p]));
const thread = new Map(readPosts(await load("thread.json")).map((p) => [p.id, p]));
const get = (posts: Map<string, Post>, id: string) => {
  const p = posts.get(id);
  if (!p) throw new Error(`no post ${id}`);
  return p;
};

test("the filter spec's @metrodesk example gives exactly its input", async () => {
  const want = JSON.parse(await load("metrodesk-input.json"));
  expect(buildInput(get(home, "2001"))).toEqual(want);
  expect(JSON.stringify(buildInput(get(home, "2001")))).toBe(JSON.stringify(want));
});

describe("tweets", () => {
  test("every tweet is read, wrapped or not; reposts and cursors aren't posts", () => {
    expect([...home.keys()]).toEqual(["2001", "2002", "2003", "2004", "2006", "2007", "2008", "2009", "2010"]);
  });

  test("a TweetWithVisibilityResults post reads as its tweet", () => {
    const p = get(home, "2001");
    expect(p.author).toMatchObject({ handle: "metrodesk", followers: 182_000, following: 410, posts: 51_234, blue: true, verifiedType: "Business", professional: "Business" });
    expect(p.media).toEqual([{ kind: "video", image: "https://pbs.twimg.com/amplify_video_thumb/1/img/abc.jpg", seconds: 42, creditedTo: "cityhall" }]);
    expect(p.counts).toEqual({ views: 2_400_000, likes: 3_100, replies: 220, reposts: 540, quotes: 61 });
  });
});

test("X's rewrite keeps a post's fields elsewhere, and reads the same", async () => {
  const posts = new Map(readPosts(await load("home-rewrite.json")).map((p) => [p.id.slice(-1), p]));
  expect([...posts.keys()]).toEqual(["2", "1", "4", "5", "6"]);
  const ada = { handle: "adapots", name: "Ada", bio: "pots & kilns", blue: true, youFollow: true, followers: 120, following: 80, posts: 900, createdAt: "2025-12-14T00:28:52.860Z" };
  expect(posts.get("2")).toMatchObject({
    author: ada,
    text: "Glaze & fire notes https://kiln.example/notes",
    media: [{ kind: "video", image: "https://pbs.twimg.com/amplify_video_thumb/1/a.jpg", seconds: 12, creditedTo: "benthrows" }],
    counts: { views: 9_000, likes: 50, replies: 4, reposts: 6, quotes: 2 },
    quote: { text: "First bowl off the wheel", author: { handle: "benthrows" } },
    promoted: false,
  });
  expect(posts.get("2")!.createdAt).toStartWith("2026-12");
  expect(posts.get("4")).toMatchObject({ replyTo: { handle: "adapots", post: { id: "2130000000000000002" } } });
  expect(posts.get("5")).toMatchObject({ promoted: true, author: { verifiedType: "Business", badge: { type: "BusinessLabel", text: "Clay Group" } } });
  // An account from before dated ids: numbered in order, so about when is known.
  expect(posts.get("5")!.author.createdAt).toStartWith("2007-01");
  expect(posts.get("6")).toMatchObject({ text: "Kiln opening day", repostedBy: { handle: "adapots", youFollow: true } });
  expect(readPosts('{"a":{"__typename":"Tweet","rest_id":"2130000000000000002","legacy":{},"core":{"user_results":{"result":{"__typename":"User","core":{"screen_name":"adapots"}}}}}}')).toEqual([]);
});

describe("text", () => {
  test("a long post reads its note's text and entities; media links are removed using legacy.entities", () => {
    expect(get(home, "2003").text).toBe("Why bridges hum in the wind, a thread of sorts. The full write-up is at https://bridges.example/hum and the sound files at https://sounds.example/bridges");
  });

  test("a short post's links are expanded and its media link removed", () => {
    expect(get(home, "2001").text).toBe("BREAKING: The city council approved the new tram line tonight. Construction starts in March.");
  });

  test("a short post's text is unescaped", () => {
    expect(get(home, "2004").text).toBe("Tea & biscuits, or coffee <3?");
  });
});

describe("cards and notes", () => {
  test("a link card: title, description, and the vanity URL as its domain", () => {
    expect(get(home, "2003").card).toEqual({ title: "Why bridges hum", description: "Wind, cables and resonance.", domain: "bridges.example" });
  });

  test("a poll card lists its choices", () => {
    expect(get(home, "2004").card).toEqual({ poll: ["Tea", "Coffee", "Neither"] });
  });

  test("a community note", () => {
    expect(get(home, "2009").note).toEqual({ text: "The photo is from 2019, not last week." });
  });

  test("X Articles, unified_card, alt text, and identity profile labels", () => {
    const payload = JSON.stringify({
      tweet: {
        rest_id: "9001",
        core: {
          user_results: {
            result: {
              __typename: "User",
              rest_id: "u1",
              core: { screen_name: "essayist", name: "Essayist" },
              identity_profile_labels_highlighted_label: { label: { userLabelType: "BusinessLabel", description: "DraftKings" } },
            },
          },
        },
        article: { article_results: { result: { title: "Zero-Downtime Postgres", preview_text: "How we moved 40TB." } } },
        card: {
          legacy: {
            name: "unified_card",
            binding_values: [
              {
                key: "unified_card",
                value: {
                  string_value: JSON.stringify({
                    component_objects: { d1: { type: "details", data: { title: { content: "Card Title" } } } },
                    destination_objects: { b1: { data: { url_data: { vanity: "example.com" } } } },
                  }),
                },
              },
            ],
          },
        },
        legacy: {
          full_text: "Wrote this up https://t.co/abc",
          entities: {},
          extended_entities: {
            media: [{ type: "photo", media_url_https: "https://pbs.twimg.com/media/a.jpg", ext_alt_text: "Chart showing p99 latency" }],
          },
        },
      },
    });
    const [p] = readPosts(payload);
    expect(p?.article).toEqual({ title: "Zero-Downtime Postgres", preview: "How we moved 40TB." });
    expect(p?.card).toEqual({ title: "Card Title", domain: "example.com" });
    expect(p?.media[0]?.alt).toBe("Chart showing p99 latency");
    expect(p?.author.badge).toEqual({ type: "BusinessLabel", text: "DraftKings" });
    expect(contextOf(p!)).toBe(8);
  });

  test("mergePost merges context monotonically and keeps a followed reposter", () => {
    const base = get(home, "2001");
    const kept: Post = structuredClone(base);
    const next: Post = structuredClone(base);
    delete next.quote;
    next.note = { text: "Added context." };
    next.repostedBy = { id: "u2", handle: "stranger", name: "Stranger", bio: "", blue: false, youFollow: false };
    kept.repostedBy = { id: "u1", handle: "friend", name: "Friend", bio: "", blue: false, youFollow: true };
    const merged = mergePost(kept, next);
    expect(merged.quote?.id).toBe("2002");
    expect(merged.note).toEqual({ text: "Added context." });
    expect(merged.repostedBy?.handle).toBe("friend");
  });
});

describe("promoted and reposts", () => {
  test("a repost becomes its original, by the reposter, and inherits the repost's promoted entry", () => {
    const p = get(home, "2004");
    expect(p.author.handle).toBe("poll_place");
    expect(p.repostedBy?.handle).toBe("relay_desk");
    expect(p.promoted).toBe(true);
  });

  test("an entry marked by promotedMetadata", () => {
    expect(get(home, "2010").promoted).toBe(true);
    expect(get(home, "2009").promoted).toBe(false);
  });
});

describe("quotes and parents, one level deep", () => {
  test("a quote by quoted_status_result", () => {
    const q = get(home, "2001").quote;
    expect(q?.id).toBe("2002");
    expect(q?.author).toMatchObject({ handle: "cityhall", followers: 90_000, verifiedType: "Government" });
  });

  test("a quote by quotedRefResult, found elsewhere in the response, without its own quote", () => {
    const q = get(home, "2006").quote;
    expect(q?.id).toBe("2007");
    expect(q?.text).toBe("Adding to my own claim.");
    expect(q?.quote).toBeUndefined();
    expect(get(home, "2007").quote?.id).toBe("2008");
  });

  test("a parent in the same response, with only who it was answering", () => {
    const p = get(thread, "3002");
    expect(p.replyTo?.handle).toBe("orbit_watch");
    expect(p.replyTo?.post?.id).toBe("3001");
    expect(p.replyTo?.post?.replyTo).toEqual({ handle: "orbit_watch" });
  });

  test("a parent not in the response is joined once it's known, read on its own", () => {
    const reply = structuredClone(get(thread, "3003"));
    expect(reply.replyTo).toEqual({ id: "2990", handle: "someone_else" });
    joinParents([reply], () => undefined);
    expect(reply.replyTo!.post).toBeUndefined();
    const parent = { ...get(home, "2001"), id: "2990" };
    expect(parent.quote).toBeDefined();
    joinParents([reply], (id) => (id === "2990" ? parent : undefined));
    expect(reply.replyTo!.post).toMatchObject({ id: "2990", text: parent.text });
    expect(reply.replyTo!.post!.quote).toBeUndefined();
  });
});

describe("counts", () => {
  test("missing account counts stay unknown", () => {
    const a = get(home, "2009").author;
    expect("followers" in a || "following" in a || "posts" in a).toBe(false);
    expect(buildInput(get(home, "2009"))[0]).toMatchObject({ text: expect.stringContaining("Author: Quiet Corner (@quiet_corner).\n") });
  });

  test("missing post counts and views are 0, and Reach is left out", () => {
    const p = get(home, "2009");
    expect(p.counts).toEqual({ views: 0, likes: 0, replies: 0, reposts: 0, quotes: 0 });
    expect(JSON.stringify(buildInput(p))).not.toContain("Reach:");
  });
});

describe("intake", () => {
  test("GraphQL is read, except direct messages", () => {
    expect(wanted("https://x.com/i/api/graphql/abc123/HomeTimeline?variables=%7B%7D")).toBe(true);
    expect(wanted("https://x.com/i/api/graphql/abc123/TweetDetail")).toBe(true);
    for (const op of ["DmInbox", "DMMessageListQuery", "ChatConversation", "InboxTimeline", "dm_conversation"]) {
      expect(wanted(`https://x.com/i/api/graphql/abc123/${op}`)).toBe(false);
    }
    expect(wanted("https://x.com/i/api/1.1/dm/inbox_initial_state.json")).toBe(false);
    // The rewrite asks api.x.com.
    expect(wanted("https://api.x.com/graphql/abc123/HomeTimeline?variables=%7B%7D")).toBe(true);
    for (const op of ["DmInbox", "ChatConversation", "InboxTimeline"]) expect(wanted(`https://api.x.com/graphql/abc123/${op}`)).toBe(false);
    for (const other of ["https://api.x.com/1.1/dm/inbox.json", "https://api.x.com.example/graphql/abc/HomeTimeline", "https://example.com/https://api.x.com/graphql/abc/HomeTimeline", "http://api.x.com/graphql/abc/HomeTimeline"]) {
      expect(wanted(other)).toBe(false);
    }
  });

  test("posts inside the rewrite's own pages are read from its scripts, which are never run", async () => {
    const text = 'A <b> "quoted" \\x3C back\\slash';
    const compact = JSON.stringify(JSON.parse(await load("home-rewrite.json")));
    const body = compact.replace("First bowl off the wheel", () => JSON.stringify(text).slice(1, -1));
    const literal = JSON.stringify(body).replaceAll("<", "\\x3C");
    const script = `($R=>$R[9].next($R[10]={kind:1,key:"abc{\\"id\\":1}",n:{data:"{\\"viewer\\":1}"},data:${literal}}))($R["tsr"]);document.currentScript.remove()`;
    expect(embedded(script).map((b) => readPosts(b))).toEqual([readPosts(body)]);
    expect(readPosts(body).map((p) => p.text)).toContain(text);
    for (const broken of ["", '"{\\"', '"{\\"rest_id', '"{\\"rest_id\\"}"', `"{\\"rest_id${"\\\\".repeat(50_000)}`]) expect(embedded(broken).flatMap(readPosts)).toEqual([]);
  });

  test("follow and unfollow responses", () => {
    expect(readFollow("https://x.com/i/api/1.1/friendships/create.json", '{"screen_name":"Tea_Lover"}')).toEqual({ handle: "Tea_Lover", following: true });
    expect(readFollow("https://x.com/i/api/1.1/friendships/destroy.json", '{"screen_name":"tea_lover"}')).toEqual({ handle: "tea_lover", following: false });
    expect(readFollow("https://x.com/i/api/1.1/friendships/create.json", "not json")).toBeUndefined();
  });

  test("anything else reads as no posts, without throwing", () => {
    for (const body of ["", "null", "5", '"text"', "[]", "[null]", "{", '{"data":{"user":{"result":{"__typename":"User"}}}}', '{"legacy":{},"rest_id":5}']) {
      expect(readPosts(body)).toEqual([]);
    }
  });
});
