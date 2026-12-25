// Everything specific to X: its GraphQL responses read into posts, which pages are judged, and
// the markup the content script finds posts in. X's data is untrusted: any shape is tolerated.
//
// X serves two sites at x.com (December 2026): the old one, and a rewrite it moves accounts to.
// Both send the same timelines, but the rewrite keeps a post's fields in different places. Each
// read below tries the rewrite's place first, so a post reads the same from either.

import type { Account, Article, Card, Media, Place, Post } from "./filter";

// X's JSON has no schema worth writing down; every read below is guarded.
type Json = any;

const isObj = (v: unknown): v is Record<string, Json> => typeof v === "object" && v !== null;
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const unwrap = (t: Json) => (t?.__typename === "TweetWithVisibilityResults" ? t.tweet : t);
/** The rewrite also sends stubs of posts it has sent in full elsewhere, with an id and little else. */
const isTweet = (t: Json) => isObj(t) && typeof t.rest_id === "string" && isObj(t.legacy) && typeof (t.details ?? t.legacy).full_text === "string";
const iso = (v: unknown) => {
  const t = typeof v === "string" ? Date.parse(v) : Number.NaN;
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
};
// An account's count may be unknown; a post's count is 0 when missing.
const accountCount = (v: unknown) => (v == null ? undefined : Number.isFinite(Number(v)) ? Number(v) : 0);
const postCount = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** The DOM event page.ts copies responses to the content script with, as `url + "\n" + body`. Any page script can forge one. */
export const EVENT = "slopgoblin:response";
const GRAPHQL = /^https:\/\/(?:x\.com\/i\/api|api\.x\.com)\/graphql\//;
const FRIENDSHIP = /^https:\/\/(?:x\.com\/i\/api|api\.x\.com)\/1\.1\/friendships\/(create|destroy)\.json/;
// Private conversations are never read. The operation name is the path's last segment; the rest
// carries random hashes that could match by chance.
const PRIVATE = /dm|chat|message|inbox|conversation/i;

/** Whether a response from this address is copied to the content script at all. */
export function wanted(url: string): boolean {
  if (FRIENDSHIP.test(url)) return true;
  if (!GRAPHQL.test(url)) return false;
  const operation = url.split(/[?#]/)[0]!.split("/").pop() ?? "";
  return !PRIVATE.test(operation);
}

export function readFollow(url: string, body: string): { handle: string; following: boolean } | undefined {
  const m = FRIENDSHIP.exec(url);
  if (!m) return;
  try {
    const handle = str(JSON.parse(body)?.screen_name);
    return handle ? { handle, following: m[1] === "create" } : undefined;
  } catch {
    return;
  }
}

// Ids since late 2015 hold the time they were made.
const idDate = (id: unknown) => (typeof id === "string" && /^\d{15,}$/.test(id) ? new Date(Number(BigInt(id) >> 22n) + 1288834974657).toISOString() : undefined);

// The rewrite leaves out when an account was made. Before those ids, accounts were numbered in
// order: these are the numbers reached each January and July from 2007 on. Good to a few weeks.
const SIGNUPS = [
  742143, 7587032, 11835032, 15553222, 18964685, 50756236, 101852818, 162124540, 242423151, 334209605, 452540168, 627294573, 1042765170, 1542862735,
  2282257957, 2660611524, 2969015668, 3395845823, 4656272179,
];

function signupDate(id: unknown): string | undefined {
  const exact = idDate(id);
  if (exact || typeof id !== "string" || !/^\d{1,14}$/.test(id)) return exact;
  const next = SIGNUPS.findIndex((n) => n > Number(id));
  const i = next < 0 ? SIGNUPS.length - 1 : Math.max(1, next);
  const part = (Number(id) - SIGNUPS[i - 1]!) / (SIGNUPS[i]! - SIGNUPS[i - 1]!);
  return new Date(Date.UTC(2007, (i - 1 + Math.min(1, Math.max(0, part))) * 6, 1)).toISOString();
}

function readAccount(u: Json): Account | undefined {
  if (u?.__typename !== "User") return;
  const { core, legacy } = u;
  const handle = str(core?.screen_name) ?? str(legacy?.screen_name);
  if (!handle) return;
  const rewrite = typeof u.verification?.is_blue_verified === "boolean";
  const a: Account = {
    id: str(u.rest_id) ?? "",
    handle,
    name: str(core?.name) ?? str(legacy?.name) ?? handle,
    bio: str(u.profile_bio?.description) ?? str(legacy?.description) ?? "",
    blue: (rewrite ? u.verification : u).is_blue_verified === true,
    youFollow: u.relationship_perspectives?.following === true || legacy?.following === true,
  };
  const website = str(u.website?.url);
  if (website) a.website = website;
  const createdAt = iso(core?.created_at ?? legacy?.created_at) ?? (rewrite ? signupDate(u.rest_id) : undefined);
  if (createdAt) a.createdAt = createdAt;
  const counts = u.relationship_counts;
  const followers = accountCount(counts?.followers ?? legacy?.followers_count);
  if (followers !== undefined) a.followers = followers;
  const following = accountCount(counts?.following ?? legacy?.friends_count);
  if (following !== undefined) a.following = following;
  const posts = accountCount(u.tweet_counts?.tweets ?? legacy?.statuses_count);
  if (posts !== undefined) a.posts = posts;
  const verifiedType = str(u.verification?.verified_type);
  if (verifiedType) a.verifiedType = verifiedType;
  const professional = str(u.professional?.professional_type);
  if (professional) a.professional = professional;
  const selfLabel = str(u.parody_commentary_fan_label);
  if (selfLabel && selfLabel !== "None") a.selfLabel = selfLabel;
  const label = u.affiliates_highlighted_label?.label ?? u.identity_profile_labels_highlighted_label?.label;
  if (isObj(label)) a.badge = { type: str(label.user_label_type) ?? str(label.userLabelType) ?? "", text: str(label.description) ?? "" };
  const avatar = str(u.avatar?.image_url);
  if (avatar) a.avatar = avatar;
  return a;
}

// X escapes these three in a short post's text, and nothing anywhere else. "&amp;" goes last, so a
// post that spells out "&lt;" still does.
const unescape = (s: string) => s.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

function readText(t: Json): string {
  const { legacy } = t;
  const note = t.note_tweet?.note_tweet_results?.result;
  const noteText = str(note?.text);
  let text = noteText ?? unescape(str(t.details?.full_text) ?? str(legacy.full_text) ?? "");
  const urls = (noteText === undefined ? undefined : note.entity_set?.urls) ?? t.url_entities ?? legacy.entities?.urls;
  for (const u of Array.isArray(urls) ? urls : []) {
    const from = str(u?.url);
    const to = str(u?.expanded_url);
    if (from && to) text = text.replaceAll(from, to);
  }
  // Media links always come from legacy.entities, even for long posts.
  const media = legacy.entities?.media;
  for (const m of Array.isArray(media) ? media : []) {
    const url = str(m?.url);
    if (url) text = text.replaceAll(url, "");
  }
  // The rewrite doesn't say which link is the media's, but X always puts it last.
  if (Array.isArray(t.media_entities2) && t.media_entities2.length) text = text.replace(/\s*https:\/\/t\.co\/\w+\s*$/, "");
  return text.trim();
}

const MEDIA_KINDS: Record<string, Media["kind"]> = { photo: "photo", video: "video", animated_gif: "gif" };

function readMedia(t: Json): Media[] {
  const list = t.media_entities2 ?? t.legacy.extended_entities?.media ?? t.legacy.entities?.media;
  const media: Media[] = [];
  for (const m of Array.isArray(list) ? list : []) {
    const kind = MEDIA_KINDS[str(m?.type) ?? ""];
    const image = str(m?.media_url_https);
    if (!kind || !image) continue;
    const item: Media = { kind, image };
    const ms = m.video_info?.duration_millis;
    if (ms) item.seconds = Math.round(ms / 1000);
    const creditedTo = str(m.source_user_results?.result?.core?.screen_name);
    if (creditedTo) item.creditedTo = creditedTo;
    const alt = str(m?.ext_alt_text)?.trim();
    if (alt) item.alt = alt;
    media.push(item);
  }
  return media;
}

function readCard(card: Json): Card | undefined {
  const c = card?.legacy;
  if (typeof c?.name !== "string") return;
  const values = new Map<string, string>();
  for (const b of Array.isArray(c.binding_values) ? c.binding_values : []) {
    if (typeof b?.key === "string" && typeof b.value?.string_value === "string") values.set(b.key, b.value.string_value);
  }
  const out: Card = {};
  const title = values.get("title");
  if (title !== undefined) out.title = title;
  const description = values.get("description");
  if (description !== undefined) out.description = description;
  const domain = values.get("domain") ?? values.get("vanity_url");
  if (domain !== undefined) out.domain = domain;
  const poll = ["choice1_label", "choice2_label", "choice3_label", "choice4_label"].flatMap((k) => values.get(k) ?? []);
  if (poll.length) out.poll = poll;
  const unified = values.get("unified_card");
  if (unified && !out.title && !out.poll) {
    try {
      const u = JSON.parse(unified);
      const comps: Json[] = isObj(u?.component_objects) ? Object.values(u.component_objects) : [];
      const details = comps.find((x) => x?.type === "details")?.data;
      const dests: Json[] = isObj(u?.destination_objects) ? Object.values(u.destination_objects) : [];
      const vanity = dests.map((x) => str(x?.data?.url_data?.vanity)).find(Boolean);
      const ut = str(details?.title?.content);
      const us = str(details?.subtitle?.content);
      if (ut) out.title = ut;
      if (vanity) out.domain = vanity;
      else if (us) out.description = us;
    } catch {}
  }
  if (!out.title && !out.description && !out.domain && !out.poll) return;
  return out;
}

function readArticle(article: Json): Article | undefined {
  const r = article?.article_results?.result;
  if (!isObj(r)) return;
  const title = str(r.title)?.trim();
  const preview = str(r.preview_text)?.trim();
  if (!title && !preview) return;
  return { ...(title && { title }), ...(preview && { preview }) };
}

interface Parsed {
  tweets: Map<string, Json>;
  promoted: Set<string>;
}

// Quotes and parents go one level deep: theirs are dropped.
function readPost(t: Json, r: Parsed, top: boolean): Post | undefined {
  const author = readAccount(t.core?.user_results?.result);
  if (!author) return;
  const { legacy } = t;
  const counts = isObj(t.counts) ? t.counts : legacy;
  const disclosure = t.content_disclosure;
  const post: Post = {
    id: t.rest_id,
    author,
    createdAt: iso(legacy.created_at) ?? idDate(t.rest_id) ?? "",
    text: readText(t),
    media: readMedia(t),
    paidPromotion: disclosure?.advertising_disclosure?.is_paid_promotion === true,
    aiMedia: disclosure?.ai_generated_disclosure?.has_ai_generated_media === true,
    sensitive: legacy.possibly_sensitive === true,
    promoted: r.promoted.has(t.rest_id),
    counts: {
      views: postCount(t.views?.count),
      likes: postCount(counts.favorite_count),
      replies: postCount(counts.reply_count),
      reposts: postCount(counts.retweet_count),
      quotes: postCount(counts.quote_count),
    },
  };
  const card = readCard(t.card);
  if (card) post.card = card;
  const article = readArticle(t.article);
  if (article) post.article = article;
  const note = str(t.birdwatch_pivot?.subtitle?.text);
  if (note) post.note = { text: note };
  if (!top) return post;

  let quoted = unwrap((t.quoted_tweet_results ?? t.quoted_status_result)?.result);
  if (!isTweet(quoted)) quoted = r.tweets.get(str(t.quoted_tweet_results?.rest_id) ?? str(t.quotedRefResult?.result?.rest_id) ?? "");
  const quote = isTweet(quoted) ? readPost(quoted, r, false) : undefined;
  if (quote) post.quote = quote;

  const to = answers(t);
  if (to) {
    post.replyTo = to;
    const raw = r.tweets.get(to.id);
    const parent = raw && readPost(raw, r, false);
    if (parent) to.post = withoutParent(parent, answers(raw));
  }
  return post;
}

/** The post this one answers, by id, and its author's handle when X says. */
function answers(t: Json): (NonNullable<Post["replyTo"]> & { id: string }) | undefined {
  const id = str(t.reply_to_results?.rest_id) ?? str(t.legacy.in_reply_to_status_id_str);
  if (!id) return;
  const handle = str(t.reply_to_user_results?.result?.core?.screen_name) ?? str(t.legacy.in_reply_to_screen_name);
  return { id, ...(handle && { handle }) };
}

/** A parent keeps only who it was answering, which shows when an author answers their own replier. */
const withoutParent = (parent: Post, to: Post["replyTo"]): Post => (to?.handle ? { ...parent, replyTo: { handle: to.handle } } : parent);

/** Every post in one GraphQL response body. A repost reads as its original, with `repostedBy` set. */
export function readPosts(body: string): Post[] {
  let data: Json;
  try {
    data = JSON.parse(body);
  } catch {
    return [];
  }
  const r: Parsed = { tweets: new Map(), promoted: new Set() };
  // Depth first, in document order, without recursion: bodies are large and their depth is X's to choose.
  const stack: Json[] = isObj(data) ? [data] : [];
  while (stack.length) {
    const o = stack.pop();
    if (!Array.isArray(o)) {
      if (isTweet(o)) {
        const kept = r.tweets.get(o.rest_id);
        if (!kept || (!kept.core && o.core)) r.tweets.set(o.rest_id, o);
      }
      if (isObj(o.promotedMetadata) || str(o.entry_id ?? o.entryId)?.startsWith("promoted-")) {
        const t = unwrap(o.tweet_results?.result ?? o.itemContent?.tweet_results?.result ?? o.content?.itemContent?.tweet_results?.result);
        if (typeof t?.rest_id === "string") r.promoted.add(t.rest_id);
      }
    }
    const children = Object.values(o);
    for (let i = children.length - 1; i >= 0; i--) if (isObj(children[i])) stack.push(children[i]);
  }

  const reposts = new Map<string, { by?: Account; promoted: boolean }>();
  const originals: Json[] = [];
  for (const t of r.tweets.values()) {
    const original = unwrap((t.legacy.retweeted_status_results ?? t.legacy.retweeted_status_result)?.result);
    if (!isTweet(original)) originals.push(t);
    else {
      const prev = reposts.get(original.rest_id);
      const by = readAccount(t.core?.user_results?.result);
      const promoted = r.promoted.has(t.rest_id) || !!prev?.promoted;
      reposts.set(original.rest_id, { by: prev?.by?.youFollow ? prev.by : (by ?? prev?.by), promoted });
    }
  }
  const posts: Post[] = [];
  for (const t of originals) {
    const post = readPost(t, r, true);
    if (!post) continue;
    const repost = reposts.get(post.id);
    if (repost?.promoted) post.promoted = true;
    if (repost?.by) post.repostedBy = repost.by;
    posts.push(post);
  }
  return posts;
}

/**
 * On the rewrite, a post, search or explore page opened by its address comes with its first posts
 * inside it: X's scripts there hold each response as a string. They're read as text, never run.
 */
export function embedded(script: string): string[] {
  const bodies: string[] = [];
  for (let at = script.indexOf('"{\\"'); at >= 0; at = script.indexOf('"{\\"', at)) {
    let end = at + 1;
    while (end < script.length && script[end] !== '"') end += script[end] === "\\" ? 2 : 1;
    const literal = script.slice(at, end + 1);
    at = end + 1;
    if (!literal.includes("rest_id")) continue;
    try {
      // A JavaScript string is JSON's but for \x escapes.
      bodies.push(JSON.parse(literal.replace(/\\(x[\da-f]{2}|[^])/gi, (all, e: string) => (e.length === 3 ? `\\u00${e.slice(1)}` : all))));
    } catch {}
  }
  return bodies;
}

/** Hands over each response in the page itself, as it loads. Pages of messages and chats are never read. */
export function onEmbedded(found: (body: string) => void) {
  if (/^\/(messages|i\/chat)\b/.test(location.pathname)) return;
  const scripts = new Set<HTMLScriptElement>();
  const read = () => {
    for (const s of scripts) {
      // One has all its text once something follows it, or it has run and taken itself out.
      if (document.readyState === "loading" && s.isConnected && !s.nextSibling) continue;
      scripts.delete(s);
      for (const body of embedded(s.textContent ?? "")) found(body);
    }
  };
  const watch = new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) if (n instanceof HTMLScriptElement && !n.src) scripts.add(n);
    read();
  });
  watch.observe(document, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", () => (read(), watch.disconnect()), { once: true });
}

/**
 * The same post arrives again and again. Keep all context ever seen: merge quote, parent,
 * community note and article monotonically, and keep a followed reposter.
 */
export function mergePost(kept: Post, next: Post): Post {
  if (!kept.quote && next.quote) kept.quote = next.quote;
  if (!kept.replyTo?.post && next.replyTo?.post) kept.replyTo = next.replyTo;
  if (!kept.note && next.note) kept.note = next.note;
  if (!kept.article && next.article) kept.article = next.article;
  kept.counts = next.counts;
  kept.author.youFollow = next.author.youFollow;
  if (next.repostedBy && !kept.repostedBy?.youFollow) kept.repostedBy = next.repostedBy;
  if (next.promoted) kept.promoted = true;
  return kept;
}

/**
 * A thread's replies can arrive without the post they answer, which X sends in another response.
 * Gives each reply its parent once both are known, as a post read on its own.
 */
export function joinParents(replies: Iterable<Post>, find: (id: string) => Post | undefined) {
  for (const p of replies) {
    const parent = p.replyTo?.id && !p.replyTo.post ? find(p.replyTo.id) : undefined;
    if (!parent) continue;
    const { quote, replyTo, repostedBy, ...alone } = parent;
    p.replyTo!.post = withoutParent(alone, replyTo);
  }
}

/** Which context an answer had, so a post is asked again only when later data adds some. */
export const contextOf = (p: Post) => (p.quote ? 1 : 0) | (p.replyTo?.post ? 2 : 0) | (p.note ? 4 : 0) | (p.article ? 8 : 0);

const OPENED = /^\/\w+\/status\/(\d+)/;
export const placeOf = (path: string): Place => (OPENED.test(path) ? "replies" : "feed");

const FEEDS = /^\/(home|search|hashtag|explore|i\/(trending|nba|nfl|nhl|mlb|ncaafb))\b/;

/**
 * Posts are judged where they're drawn: the home feed, search, explore, trending, X's pages for
 * sports leagues and games, and on a status page only the replies under the opened post, and the
 * ads between them, which are often older than it. Profiles, lists, bookmarks and the rest never.
 */
export function inScope(path: string, id: string, ad = false): boolean {
  const opened = OPENED.exec(path)?.[1];
  if (!opened) return FEEDS.test(path);
  return id !== opened && (ad || (/^\d+$/.test(id) && BigInt(id) > BigInt(opened)));
}

// Markup (December 2026). A cell is the element around one post and nothing else. On the old site
// that's an item of X's list. On the rewrite it's the post itself, as one item can hold several.

const OLD = '[data-testid="cellInnerDiv"]';
/** X's code positions a list once it runs it. Until then a list X's server drew is X's alone. */
const PLACED = "position: relative";
const LIST = `ul[style*="${PLACED}"]`;
const ITEM = `${LIST} > li`;
const POST = '[role="article"][data-href]';
const CELL = `${OLD}, ${ITEM} ${POST}`;

/** Every cell on the page. Chrome finds each site's far faster alone than both as one selector, and a page has only one's. */
export const findCells = () => [OLD, `${ITEM} ${POST}`].flatMap((s) => [...document.querySelectorAll<HTMLElement>(s)]);

/** Whether this is X's code taking over a list its server drew. */
export const tookOver = (r: MutationRecord) => r.type === "attributes" && (r.target as Element).matches(LIST) && !r.oldValue?.includes(PLACED);

/**
 * Posts on a page with no cell at all, which means X has changed its markup. Only on pages whose
 * posts are judged, not under an overlay, and once X's code has had time to take the page over.
 */
export const strays = () =>
  performance.now() > 10_000 && inScope(location.pathname, "", true) && !findCells().length && !document.querySelector(OVERLAY) ? document.querySelectorAll('[role="article"]').length : 0;

/** The composer or a photo, drawn over the page. The address is its own while it's open, and the page keeps its posts. */
export const OVERLAY = '[aria-modal="true"]';

const idIn = (href: string | null | undefined) => /\/status\/(\d+)/.exec(href ?? "")?.[1];

/**
 * The post drawn in a cell, if there is one. `ad` looks for X's label, which takes a search of the
 * whole post: an ad's link to itself may be missing on the old site.
 */
export function readCell(cell: Element): { id?: string; ad(): { handle?: string; text: string } | undefined } | undefined {
  if (cell.matches(POST)) {
    const href = cell.getAttribute("data-href");
    const isAd = () => cell.closest(ITEM)?.getAttribute("data-key")?.startsWith("promoted-") || cell.querySelector('[id$="-promoted"]');
    return { id: idIn(href), ad: () => (isAd() ? { handle: /^\/(\w+)\//.exec(href ?? "")?.[1], text: cell.querySelector('[id$="-text"]')?.textContent ?? "" } : undefined) };
  }
  const article = cell.querySelector('article[data-testid="tweet"]');
  if (!article) return;
  // The post's own timestamp link comes before a quoted post's.
  const own = [...article.querySelectorAll('a[href*="/status/"]')].find((a) => a.querySelector("time"));
  // X wraps ads in placementTracking outside the article. It also wraps videos, inside it.
  const isAd = () => cell.contains(article.parentElement!.closest('[data-testid="placementTracking"]'));
  const part = (name: string) => article.querySelector(`[data-testid="${name}"]`)?.textContent ?? "";
  return { id: idIn(own?.getAttribute("href")), ad: () => (isAd() ? { handle: /@(\w+)/.exec(part("User-Name"))?.[1], text: part("tweetText") } : undefined) };
}

type Side = "previousElementSibling" | "nextElementSibling";

/** On a status page the old site puts an empty cell, with no height, between the replies. */
const isSpacer = (cell: Element) => cell.matches(OLD) && !cell.firstElementChild?.firstElementChild;

/**
 * The cell drawn right above or below this one. Null is something else there, like a button for
 * more replies, and undefined is nothing to go by: X keeps only what's near the screen in the page.
 */
export function beside(cell: Element, side: Side): Element | null | undefined {
  if (cell.matches(OLD)) {
    let n = isSpacer(cell) ? null : cell[side];
    while (n && isSpacer(n)) n = n[side];
    return n ?? undefined;
  }
  if (cell[side]) return cell[side].matches(CELL) ? cell[side] : null;
  const item = cell.closest(ITEM);
  const next = item?.[side];
  if (!item || !next?.matches(ITEM)) return;
  if (Math.abs(Number(item.getAttribute("data-index")) - Number(next.getAttribute("data-index"))) !== 1) return;
  const up = side === "previousElementSibling";
  const found = [...next.querySelectorAll(CELL)].at(up ? -1 : 0);
  return found && !found[up ? "nextElementSibling" : "previousElementSibling"] ? found : null;
}

export type Theme = "light" | "dim" | "dark";

export function readTheme(): Theme {
  const [r = 255, g = 255, b = 255, a = 1] = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
  const sum = r + g + b;
  return a === 0 || sum > 384 ? "light" : sum > 30 ? "dim" : "dark";
}

export interface Viewer {
  id?: string;
  handle?: string;
}

export function readViewer(): Viewer {
  const id = /(?:^|;\s*)twid=u%3D(\d+)/.exec(document.cookie)?.[1];
  const href = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]')?.getAttribute("href");
  const handle = href ? /^\/(\w+)/.exec(href)?.[1] : undefined;
  return { ...(id && { id }), ...(handle && { handle }) };
}
