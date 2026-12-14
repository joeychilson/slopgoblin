// Everything specific to X: its GraphQL responses read into posts, which pages are judged, and
// the markup the content script finds posts in. X's data is untrusted: any shape is tolerated.

import type { Account, Card, Media, Post } from "./filter";

// X's JSON has no schema worth writing down; every read below is guarded.
type Json = any;

const isObj = (v: unknown): v is Record<string, Json> => typeof v === "object" && v !== null;
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const unwrap = (t: Json) => (t?.__typename === "TweetWithVisibilityResults" ? t.tweet : t);
const isTweet = (t: Json): boolean => isObj(t) && typeof t.rest_id === "string" && isObj(t.legacy);
const iso = (v: unknown) => {
  const t = typeof v === "string" ? Date.parse(v) : Number.NaN;
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
};
// An account's count may be unknown; a post's count is 0 when missing.
const accountCount = (v: unknown) => (v == null ? undefined : Number.isFinite(Number(v)) ? Number(v) : 0);
const postCount = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** The DOM event page.ts copies responses to the content script with, as `url + "\n" + body`. Any page script can forge one. */
export const EVENT = "slopgoblin:response";
const GRAPHQL = "https://x.com/i/api/graphql/";
const FRIENDSHIP = /^https:\/\/x\.com\/i\/api\/1\.1\/friendships\/(create|destroy)\.json/;
// Private conversations are never read. The operation name is the path's last segment; the rest
// carries random hashes that could match by chance.
const PRIVATE = /dm|chat|message|inbox|conversation/i;

/** Whether a response from this address is copied to the content script at all. */
export function wanted(url: string): boolean {
  if (FRIENDSHIP.test(url)) return true;
  if (!url.startsWith(GRAPHQL)) return false;
  const operation = url.slice(GRAPHQL.length).split(/[?#]/)[0]!.split("/").pop() ?? "";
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

function readAccount(u: Json): Account | undefined {
  if (u?.__typename !== "User") return;
  const { core, legacy } = u;
  const handle = str(core?.screen_name) ?? str(legacy?.screen_name);
  if (!handle) return;
  const a: Account = {
    id: str(u.rest_id) ?? "",
    handle,
    name: str(core?.name) ?? str(legacy?.name) ?? handle,
    bio: str(u.profile_bio?.description) ?? str(legacy?.description) ?? "",
    blue: u.is_blue_verified === true,
    youFollow: u.relationship_perspectives?.following === true || legacy?.following === true,
  };
  const website = str(u.website?.url);
  if (website) a.website = website;
  const createdAt = iso(core?.created_at ?? legacy?.created_at);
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
  const label = u.affiliates_highlighted_label?.label;
  if (isObj(label)) a.badge = { type: str(label.userLabelType) ?? "", text: str(label.description) ?? "" };
  const avatar = str(u.avatar?.image_url);
  if (avatar) a.avatar = avatar;
  return a;
}

function readText(t: Json): string {
  const { legacy } = t;
  const note = t.note_tweet?.note_tweet_results?.result;
  const noteText = str(note?.text);
  let text = noteText ?? str(legacy.full_text) ?? "";
  const urls = (noteText === undefined ? legacy.entities : note.entity_set)?.urls ?? legacy.entities?.urls;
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
  return text.trim();
}

const MEDIA_KINDS: Record<string, Media["kind"]> = { photo: "photo", video: "video", animated_gif: "gif" };

function readMedia(legacy: Json): Media[] {
  const list = legacy.extended_entities?.media ?? legacy.entities?.media;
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
  return out;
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
  const disclosure = t.content_disclosure;
  const post: Post = {
    id: t.rest_id,
    author,
    createdAt: iso(legacy.created_at) ?? "",
    text: readText(t),
    media: readMedia(legacy),
    paidPromotion: disclosure?.advertising_disclosure?.is_paid_promotion === true,
    aiMedia: disclosure?.ai_generated_disclosure?.has_ai_generated_media === true,
    sensitive: legacy.possibly_sensitive === true,
    promoted: r.promoted.has(t.rest_id),
    counts: {
      views: postCount(t.views?.count),
      likes: postCount(legacy.favorite_count),
      replies: postCount(legacy.reply_count),
      reposts: postCount(legacy.retweet_count),
      quotes: postCount(legacy.quote_count),
    },
  };
  const card = readCard(t.card);
  if (card) post.card = card;
  const note = str(t.birdwatch_pivot?.subtitle?.text);
  if (note) post.note = { text: note };
  if (!top) return post;

  let quoted = unwrap(t.quoted_status_result?.result);
  if (!isTweet(quoted)) quoted = r.tweets.get(str(t.quotedRefResult?.result?.rest_id) ?? "");
  const quote = isTweet(quoted) ? readPost(quoted, r, false) : undefined;
  if (quote) post.quote = quote;

  const parentId = str(legacy.in_reply_to_status_id_str);
  if (parentId) {
    post.replyTo = {};
    const handle = str(legacy.in_reply_to_screen_name);
    if (handle) post.replyTo.handle = handle;
    const parent = r.tweets.has(parentId) ? readPost(r.tweets.get(parentId), r, false) : undefined;
    if (parent) post.replyTo.post = parent;
  }
  return post;
}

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
      if (isObj(o.promotedMetadata) || str(o.entryId)?.startsWith("promoted-")) {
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
    const original = unwrap(t.legacy.retweeted_status_result?.result);
    if (!isTweet(original)) originals.push(t);
    else reposts.set(original.rest_id, { by: readAccount(t.core?.user_results?.result), promoted: r.promoted.has(t.rest_id) });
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
 * The same post arrives again and again. Keep the copy with the most context: a newer copy wins
 * when it adds a quote, a parent or a community note. Otherwise it only refreshes what changes.
 */
export function mergePost(kept: Post, next: Post): Post {
  if ((!kept.quote && next.quote) || (!kept.replyTo?.post && next.replyTo?.post) || (!kept.note && next.note)) {
    if (kept.promoted) next.promoted = true;
    next.repostedBy ??= kept.repostedBy;
    return next;
  }
  kept.counts = next.counts;
  kept.author.youFollow = next.author.youFollow;
  if (next.repostedBy) kept.repostedBy = next.repostedBy;
  if (next.promoted) kept.promoted = true;
  return kept;
}

/** Which context an answer had, so a post is asked again only when later data adds some. */
export const contextOf = (p: Post) => (p.quote ? 1 : 0) | (p.replyTo?.post ? 2 : 0) | (p.note ? 4 : 0);

/**
 * Posts are judged where they're drawn: the home feed, search, explore and trending, and on a
 * status page only the replies under the opened post. Profiles, lists, bookmarks and the rest never.
 */
export function inScope(path: string, id: string): boolean {
  if (path === "/home" || /^\/(search|explore|i\/trending)/.test(path)) return true;
  const opened = /^\/\w+\/status\/(\d+)/.exec(path)?.[1];
  return opened !== undefined && /^\d+$/.test(id) && BigInt(id) > BigInt(opened);
}

// Markup (December 2026)

export const ARTICLE = 'article[data-testid="tweet"]';
export const CELL = '[data-testid="cellInnerDiv"]';

/** On a status page X puts an empty cell, with no height, between the replies. */
export const isSpacer = (cell: Element) => !cell.firstElementChild?.firstElementChild;

/** The post's own timestamp link comes before a quoted post's. */
export function articleId(article: Element): string | undefined {
  for (const a of article.querySelectorAll('a[href*="/status/"]')) {
    if (a.querySelector("time")) return /\/status\/(\d+)/.exec(a.getAttribute("href") ?? "")?.[1];
  }
}

/** X wraps ads in placementTracking outside the article; it also wraps videos, inside it. */
export const isAdArticle = (article: Element, cell: Element) => {
  const tracking = article.parentElement?.closest('[data-testid="placementTracking"]');
  return !!tracking && cell.contains(tracking);
};

export const articleHandle = (article: Element) =>
  /@(\w+)/.exec(article.querySelector('[data-testid="User-Name"]')?.textContent ?? "")?.[1];

export const articleText = (article: Element) => article.querySelector('[data-testid="tweetText"]')?.textContent ?? "";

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
