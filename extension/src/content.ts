// Runs in X's pages, in the extension's isolated world. It reads the posts in X's own data, finds
// them on screen, folds junk before it paints, draws the bar, and asks the worker about the rest.
// If the extension is updated or removed under it, it restores plain X and stops.

import { buildInput, displayName, isNsfw, label, midSentence, reason, type Kind, type Odds, type Post } from "./filter";
import { adHidden, anyGroupOn, exempt, judge, mayAsk, sureOdds, type Reader } from "./rules";
import { DEFAULTS, readSettings, trust, trusting } from "./store";
import type { Asked, Checked, Hello, Lookup, Ping, Settings, ToPopup, ToTab, ToWorker } from "./store";
import { beside, contextOf, EVENT, findCells, inScope, joinParents, mergePost, onEmbedded, OVERLAY, readCell, readFollow, readPosts, readTheme, readViewer, strays, tookOver, wanted, type Theme, type Viewer } from "./x";

const MAX_ASKING = 4;
const GAVE_UP_MS = 20_000;
const MAX_POSTS = 4000;
const AVATARS = "https://pbs.twimg.com/";
/** The goblin's silhouette, a pixel to a unit. */
const GLYPH =
  "M0 0h1v1h-1zM15 0h1v1h-1zM0 1h2v1h-2zM14 1h2v1h-2zM1 2h3v1h-3zM6 2h4v1h-4zM12 2h3v1h-3zM1 3h14v1h-14zM2 4h12v5h-12zM3 9h10v1h-10zM4 10h8v1h-8z";
const EYE_OFF =
  "M9.9 5.7A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2 2.8M6.6 6.6C3.9 8.3 2.5 12 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 5.4-1.9M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18";

let dead = false;
let ready = false;
let settings: Settings = DEFAULTS;
let letThrough = new Set<string>();
let viewer: Viewer = {};
/** The worker said to wait: Google asked for a pause, or there's no working key. Ends early when it says retry. */
let waitUntil = 0;
let unreadable = false;
let theme: Theme | undefined;

const posts = new Map<string, Post>();
const answers = new Map<string, { odds: Odds; context: number }>();
const asking = new Set<string>();
/** When each post last couldn't be judged. */
const gaveUp = new Map<string, number>();
/** Posts the reader opened with Show. */
const opened = new Set<string>();
/** Posts in a run the reader unrolled with its Show, until its Hide. */
const unrolled = new Set<string>();
/** Posts showing the let-through line, and why. */
const released = new Map<string, "post" | "author">();
/** Whether each post was hidden here when last drawn. A let-through shows its line only where it was. */
const hiddenHere = new Map<string, boolean>();
const reported = new Map<string, string>();
/** Whether the reader follows each author, by lowercase handle, as last read. */
const follows = new Map<string, boolean>();
let outbox: Checked[] = [];

const reader = (): Reader => ({ settings, letThrough, viewer });
const covered = (p: Post) => {
  const a = answers.get(p.id);
  return !!a && (contextOf(p) & ~a.context) === 0;
};

// Talking to the worker. The first failure after an update or removal restores the page.

async function send<T>(msg: ToWorker | ToPopup): Promise<T | undefined> {
  if (dead) return;
  try {
    return (await chrome.runtime.sendMessage(msg)) as T;
  } catch {
    if (!chrome.runtime?.id) teardown();
  }
}

const guard = (work: Promise<unknown>) => void work.catch(() => !chrome.runtime?.id && teardown());

// Intake: copies of X's responses from page.ts, and those inside the page. Any script on the page
// can forge them, so they are read as untrusted data, off the page's own call stack.

let inbox: { url?: string; body: string }[] = [];

function receive(body: string, url?: string) {
  if (!dead && inbox.push({ url, body }) === 1) setTimeout(readInbox);
}

function onResponse(e: Event) {
  const detail = (e as CustomEvent).detail;
  if (typeof detail !== "string") return;
  const nl = detail.indexOf("\n");
  const url = detail.slice(0, nl);
  if (wanted(url)) receive(detail.slice(nl + 1), url);
}

function readInbox() {
  const items = inbox;
  inbox = [];
  const fresh: Post[] = [];
  for (const { url, body } of items) {
    const follow = url && readFollow(url, body);
    if (follow) applyFollow(follow.handle, follow.following, true);
    else for (const p of readPosts(body)) fresh.push(remember(p));
  }
  if (!fresh.length) return;
  joinParents(posts.values(), (id) => posts.get(id));
  if (!viewer.handle) viewer = readViewer();
  void lookup(fresh);
  sync();
  pumpSoon();
}

function remember(p: Post): Post {
  const kept = posts.get(p.id);
  const post = kept ? mergePost(kept, p) : p;
  posts.delete(p.id);
  posts.set(p.id, post);
  for (const a of [p.author, p.repostedBy]) if (a) noteFollow(a.handle, a.youFollow);
  if (posts.size > MAX_POSTS + 500) evict();
  return post;
}

/** The latest reading of whether the reader follows someone applies to all their posts. */
function noteFollow(handle: string, following: boolean) {
  const h = handle.toLowerCase();
  const was = follows.get(h);
  follows.set(h, following);
  if (was === undefined || was === following) return;
  for (const p of posts.values()) {
    if (p.author.handle.toLowerCase() === h) p.author.youFollow = following;
    if (p.repostedBy?.handle.toLowerCase() === h) p.repostedBy.youFollow = following;
  }
}

function evict() {
  const inUse = new Set(drawn.map(({ c }) => c.key));
  for (const id of posts.keys()) {
    if (posts.size <= MAX_POSTS) break;
    if (inUse.has(id) || asking.has(id)) continue;
    for (const m of [posts, answers, gaveUp, reported, hiddenHere]) m.delete(id);
    link("", id);
    link(id, "");
  }
}

function applyFollow(handle: string, following: boolean, here: boolean) {
  noteFollow(handle, following);
  if (here) void send({ type: "follow", handle, following });
  sync();
  pumpSoon();
}

// Cached answers come back before most posts are drawn, so they fold before they paint.

async function lookup(list: Iterable<Post>) {
  const r = reader();
  const want = [...list].filter((p) => !sureOdds(p) && !exempt(p, r) && !covered(p)).map((p) => ({ id: p.id, context: contextOf(p) }));
  const found = want.length && (await send<Lookup>({ type: "lookup", posts: want }));
  if (!found) return;
  for (const { id, context } of want) if (found[id]) answers.set(id, { odds: found[id], context });
  sync();
}

// Asking: posts on screen first, then those drawn below by distance, up to a screen down.

let pumpTimer: ReturnType<typeof setTimeout> | undefined;
const pumpSoon = () => void (pumpTimer ??= setTimeout(pump, 50));

function pump() {
  pumpTimer = undefined;
  const now = Date.now();
  if (dead || !ready || now < waitUntil || !settings.enabled || !anyGroupOn(settings)) return;
  const r = reader();
  const queue: { post: Post; distance: number }[] = [];
  for (const { cell, c } of drawn) {
    const post = c.key && posts.get(c.key);
    if (!post) continue;
    const { top, bottom } = cell.getBoundingClientRect();
    // One that couldn't be judged is tried again after a while, or when it's scrolled away and back.
    if (bottom <= 0 || top >= 2 * innerHeight) gaveUp.delete(post.id);
    else if (!asking.has(post.id) && now - (gaveUp.get(post.id) ?? 0) > GAVE_UP_MS && mayAsk(post, r, c.path, covered(post))) queue.push({ post, distance: Math.max(0, top - innerHeight) });
  }
  queue.sort((a, b) => a.distance - b.distance);
  for (const { post } of queue.slice(0, MAX_ASKING - asking.size)) void ask(post);
}

async function ask(post: Post) {
  const { id } = post;
  const context = contextOf(post);
  asking.add(id);
  const res = await send<Asked>({ type: "ask", id, input: buildInput(post), context });
  asking.delete(id);
  if (!res || "gaveUp" in res) gaveUp.set(id, Date.now());
  else if ("wait" in res) {
    waitUntil = Math.max(waitUntil, Date.now() + res.wait);
    setTimeout(pumpSoon, res.wait);
  } else {
    answers.set(id, { odds: res.odds, context });
    sync();
  }
  pumpSoon();
}

// Matching posts to what's on screen. X recycles cells, so each one's post is read again on
// every change, and nothing left on it earlier is trusted.

interface HiddenView {
  state: "folded" | "open";
  kind: Kind;
  label: string;
  sure: boolean;
  nsfw: boolean;
  name: string;
  avatar?: string;
  /** The unrolled run this post is first in: its row is drawn above the post's own, with Hide. */
  head?: Head;
}
type Face = Pick<HiddenView, "nsfw" | "name" | "avatar">;
/** A run's row: how many posts, their kinds, and the first few faces. */
interface Head {
  count: number;
  kinds: string;
  faces: Face[];
}
/** In a run of folded posts, the first is drawn as the `run` and the rest are `tucked` under it. So is an ad, anywhere. */
type View =
  | { state: "none" }
  | { state: "tucked" }
  | HiddenView
  | ({ state: "run" } & Head)
  | { state: "released"; why: "post" | "author"; name: string };

const NONE: View = { state: "none" };
const TUCKED: View = { state: "tucked" };
/** What differs in height: a row is as tall for a run as for one post, and an unrolled run's adds one. */
const shape = (v: View) => (v.state === "run" ? "folded" : "head" in v && v.head ? `${v.state}+head` : v.state);

interface Target {
  key: string;
  post?: Post;
  /** Set where X labels it an ad, which is enough to hide it if its data never came through. */
  ad?: { handle?: string };
}

interface Shown {
  key?: string;
  /** The address of the page it's on, which decides whether it may be hidden. */
  path: string;
  view: View;
  sig: string;
  bar?: HTMLElement;
  /** An ad hidden here. The posts around it are next to each other. */
  ad?: boolean;
  /** Whether the article drawn matched a post from X's data; undefined with no article. */
  matched?: boolean;
}

const cells = new WeakMap<HTMLElement, Shown>();
/** The cells on the page, as last drawn. */
let drawn: ReturnType<typeof claim>[] = [];

const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "").slice(0, 24);

function identify(cell: HTMLElement): Target | undefined {
  const found = readCell(cell);
  if (!found) return;
  const { id } = found;
  const post = id ? posts.get(id) : undefined;
  if (post) return { key: post.id, post, ad: post.promoted ? found.ad() : undefined };
  const labeled = found.ad();
  if (!labeled) return { key: id ?? "" };
  // An ad may show "Ad" in place of a timestamp link: match it by its author and text.
  const handle = labeled.handle?.toLowerCase();
  const text = normalize(labeled.text);
  const ads = handle ? [...posts.values()].filter((p) => p.promoted && p.author.handle.toLowerCase() === handle) : [];
  const ad = ads.find((p) => normalize(p.text) === text) ?? (ads.length === 1 ? ads[0] : undefined);
  if (ad) return { key: ad.id, post: ad, ad: labeled };
  return { key: id ?? `ad:${handle}:${text}`, ad: { handle } };
}

function viewOf(t: Target | undefined, path: string): View {
  if (!ready || !t?.key) return NONE;
  const { post, ad } = t;
  if (!post) return ad && inScope(path, t.key, true) && adHidden(ad.handle, reader()) && !follows.get(ad.handle ?? "") ? TUCKED : NONE;
  const why = released.get(post.id);
  if (why) return { state: "released", why, name: displayName(post.author) };
  const judged = judge(post, reader(), path, answers.get(post.id)?.odds);
  if (!judged) return NONE;
  const { verdict: v, sure } = judged;
  // An ad leaves nothing behind, here or in the popup: X says it's one, so there's no mistake to
  // look for. Where X shows the same post without the label it's hidden like any other, and so it
  // can be opened from the popup's list.
  if (ad && !opened.has(post.id)) return v.hide ? TUCKED : NONE;
  report(post, judged);
  hiddenHere.set(post.id, v.hide);
  if (!v.hide || !v.kind) return NONE;
  const avatar = post.author.avatar?.startsWith(AVATARS) ? post.author.avatar : undefined;
  return hidden(post.id, {
    kind: v.kind,
    label: reason(v.kind, v.possibly),
    sure: !!sure,
    nsfw: isNsfw(v.kind),
    name: displayName(post.author),
    avatar,
  });
}

const hidden = (key: string, v: Omit<HiddenView, "state">): View => ({ state: opened.has(key) ? "open" : "folded", ...v });

// Runs. Folded posts in a row share one row: the first draws it, and the rest take no room. Its
// Show unrolls them under it, each with a row of its own, and its Hide puts them all back. X
// keeps only the cells near the screen in the page, so which post is under which is remembered,
// and a run reads the same with part of it out of the page.

const before = new Map<string, string>();
const after = new Map<string, string>();

/** `b` is drawn right under `a`. Either is "" for a neighbor that isn't a post in X's data. */
function link(a: string, b: string) {
  if (a === b) return;
  const wasUnder = a && after.get(a);
  if (wasUnder && wasUnder !== b) before.delete(wasUnder);
  const wasOver = b && before.get(b);
  if (wasOver && wasOver !== a) after.delete(wasOver);
  if (a && b) {
    after.set(a, b);
    before.set(b, a);
  } else if (a) after.delete(a);
  else before.delete(b);
}

const runKey = (c: Shown | null) => (c?.matched && c.key) || "";

/** Reads a cell's neighbors off the page. One that isn't drawn says nothing. */
function place(cell: HTMLElement, c: Shown) {
  const next = (side: "previousElementSibling" | "nextElementSibling") => {
    let n = beside(cell, side);
    while (n && cells.get(n as HTMLElement)?.ad) n = beside(n, side);
    return n && cells.get(n as HTMLElement);
  };
  const up = next("previousElementSibling");
  const down = next("nextElementSibling");
  if (up !== undefined) link(runKey(up), runKey(c));
  if (down !== undefined) link(runKey(c), runKey(down));
}

/** A hidden post's view, folded or opened, from X's data alone: its cell may be out of the page. */
function hiddenAt(key: string | undefined, path: string) {
  const post = key ? posts.get(key) : undefined;
  // An ad is in a run only where it had a row of its own, and then it was reported.
  const view = post && (!post.promoted || reported.has(key!)) && viewOf({ key: post.id, post }, path);
  return view && (view.state === "folded" || view.state === "open") ? view : undefined;
}

const loose = (key: string | undefined, path: string) => !!key && unrolled.has(key) && !!hiddenAt(key, path);
/** Whether a hidden post is in an unrolled run: the reader unrolled it, and another beside it. */
const out = (key: string, path: string) => unrolled.has(key) && (loose(before.get(key), path) || loose(after.get(key), path));

/**
 * A post's view if it's in a run of this kind. A rolled run is folded posts in a row. An unrolled
 * one is the posts the reader unrolled together, and stays one run while they open posts in it.
 */
function member(key: string | undefined, path: string, unrolledRun: boolean) {
  const view = hiddenAt(key, path);
  if (!key || !view) return;
  if (out(key, path)) return unrolledRun ? view : undefined;
  return !unrolledRun && view.state === "folded" ? view : undefined;
}

/** The run from its first post down. */
function runFrom(key: string, path: string, own: HiddenView, unrolledRun: boolean) {
  const run = new Map([[key, own]]);
  let k = after.get(key);
  for (let v = member(k, path, unrolledRun); k && v && !run.has(k); k = after.get(k), v = member(k, path, unrolledRun)) run.set(k, v);
  return run;
}

function inRun(key: string, path: string, own: HiddenView): View {
  const unrolledRun = out(key, path);
  if (!unrolledRun && own.state === "open") return own;
  if (member(before.get(key), path, unrolledRun)) return unrolledRun ? own : TUCKED;
  const run = [...runFrom(key, path, own, unrolledRun).values()];
  if (run.length === 1) return own;
  const kinds = [...new Set(run.map((v) => v.kind))].map((k, i) => (i ? midSentence(label(k)) : label(k)));
  const head = { count: run.length, kinds: kinds.join(", "), faces: run.slice(0, 3).map(({ nsfw, name, avatar }) => ({ nsfw, name, avatar })) };
  return unrolledRun ? { ...own, head } : { state: "run", ...head };
}

/** What a cell shows now, from the page. X recycles cells: one with another post in it starts over. */
function claim(cell: HTMLElement, covering: boolean) {
  const t = identify(cell);
  let c = cells.get(cell);
  if (c?.key !== t?.key) {
    c?.bar?.remove();
    cell.removeAttribute("data-sg");
    c = undefined;
  }
  // Under an overlay, a post already on the page stays on the page it was on.
  const path = c && covering && !cell.closest(OVERLAY) ? c.path : location.pathname;
  c ??= { key: t?.key, path, view: NONE, sig: "" };
  c.path = path;
  c.matched = t && !!t.post;
  const own = viewOf(t, path);
  c.ad = own === TUCKED;
  cells.set(cell, c);
  return { cell, c, t, own };
}

/** Draws every cell, since a run is drawn across its cells. What's already as it should be isn't touched. */
function sync(clicked?: HTMLElement) {
  if (dead) return;
  const found = findCells();
  // An overlay matters only to a post drawn at another address, and looking for one takes a search of the page.
  const covering = found.some((cell) => (cells.get(cell)?.path ?? location.pathname) !== location.pathname) && !!document.querySelector(OVERLAY);
  drawn = found.map((cell) => claim(cell, covering));
  // Last to first: a post both on the page and in the overlay after it keeps its place on the page.
  for (const { cell, c } of drawn.toReversed()) if (!c.ad) place(cell, c);
  for (const { cell, c, t, own } of drawn) {
    let view = (own.state === "folded" || own.state === "open") && t?.post ? inRun(t.key, c.path, own) : own;
    // No jumps: a post above the screen changes height only once it's back in view.
    if (c.sig && cell !== clicked && shape(view) !== shape(c.view) && cell.getBoundingClientRect().top < 0) view = c.view;
    const sig = JSON.stringify(view);
    const barLost = view.state !== "none" && view.state !== "tucked" && c.bar?.parentElement !== cell;
    if (sig !== c.sig || barLost) render(cell, c, view, cell === clicked);
    c.view = view;
    c.sig = sig;
  }
  // A post hidden back into the run above it hands the focus to that run's row.
  if (clicked && cells.get(clicked)?.view.state === "tucked") {
    let up = beside(clicked, "previousElementSibling");
    while (up && !cells.get(up as HTMLElement)?.bar) up = beside(up, "previousElementSibling");
    up?.querySelector<HTMLElement>(".sg-bar button")?.focus();
  }
  // The bars just drawn aren't news.
  observer.takeRecords();
  checkReadable();
}

const SVG = "http://www.w3.org/2000/svg";

function icon(d: string, cls: string, viewBox = "0 0 24 24") {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(SVG, "path");
  p.setAttribute("d", d);
  svg.append(p);
  return svg;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "") {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}

function button(act: string, text: string, cls: string) {
  const b = el("button", cls, text);
  b.type = "button";
  b.dataset.act = act;
  return b;
}

function face(v: Face) {
  if (v.nsfw) return icon(EYE_OFF, "sg-face sg-eye");
  const initial = el("span", "sg-face sg-initial", [...v.name.replace(/^@/, "")][0]?.toUpperCase() ?? "");
  if (!v.avatar) return initial;
  const img = el("img", "sg-face sg-avatar");
  img.alt = "";
  img.src = v.avatar;
  img.addEventListener("error", () => img.replaceWith(initial), { once: true });
  return img;
}

/** A folded post's row, or a run's: who, what and Show, or Hide on an unrolled run. */
function row(act: "show" | "unroll" | "roll", faces: Face[], what: string, more: string) {
  const all = button(act, "", "sg-row");
  const col = el("span", "sg-col");
  for (const f of faces) {
    const ring = el("span", "sg-ring");
    ring.append(face(f));
    col.append(act === "show" ? face(f) : ring);
  }
  const words = el("span", "sg-what");
  words.append(el("b", "", what), more);
  all.append(col, words, el("span", "sg-link", act === "roll" ? "Hide" : "Show"));
  return all;
}
const runRow = (head: Head, act: "unroll" | "roll") => row(act, head.faces, `${head.count} hidden posts`, ` · ${head.kinds}`);

/** On X's rewrite the bar is drawn inside the post, which X opens on any click or Enter in it. */
function newBar() {
  const bar = el("div", "sg-bar");
  for (const type of ["click", "auxclick"]) bar.addEventListener(type, (e) => e.stopPropagation());
  bar.addEventListener("keydown", (e) => void ((e.key === "Enter" || e.key === " ") && e.stopPropagation()));
  bar.addEventListener("click", onBarClick);
  return bar;
}

function render(cell: HTMLElement, c: Shown, view: View, focus: boolean) {
  if (view.state === "none" || view.state === "tucked") {
    c.bar?.remove();
    c.bar = undefined;
    if (view.state === "tucked") cell.setAttribute("data-sg", "tucked");
    else cell.removeAttribute("data-sg");
    return;
  }
  const bar = (c.bar ??= newBar());
  const active = bar.contains(document.activeElement) ? (document.activeElement as HTMLElement) : undefined;
  const onRun = active?.dataset.act === "unroll" || active?.dataset.act === "roll";
  bar.dataset.key = c.key;
  const parts: HTMLElement[] = [];
  if (view.state === "run") parts.push(runRow(view, "unroll"));
  else if (view.state !== "released" && view.head) parts.push(runRow(view.head, "roll"));
  if (view.state === "folded") {
    parts.push(row("show", [view], view.label, ` from ${view.name}`));
  } else if (view.state !== "run") {
    const line = el("div", "sg-line");
    const col = el("span", "sg-col");
    col.append(icon(GLYPH, "sg-glyph", "0 0 16 11"));
    if (view.state === "released") {
      line.append(col, el("span", "sg-words", view.why === "post" ? "This post won’t be hidden again" : `Posts from ${view.name} will always show`), button("undo", "Undo", "sg-link"));
    } else {
      const words = el("span", "sg-words");
      words.append(el("b", "", view.label));
      line.append(col, words);
      if (!view.sure) {
        const links = el("span", "sg-links");
        links.append(button("not", "Don’t hide this post", "sg-quiet"), button("always", `Always show ${view.name}`, "sg-quiet"));
        line.append(links);
      }
      line.append(button("hide", "Hide", "sg-link"));
    }
    parts.push(line);
  }
  bar.replaceChildren(...parts);
  if (cell.firstChild !== bar) cell.prepend(bar);
  cell.setAttribute("data-sg", view.state === "folded" || view.state === "run" ? "folded" : "open");
  // Focus stays on the bar when its buttons change: on the run's row if that was pressed, and
  // otherwise on the last one, Show, Hide or Undo.
  if (focus || active) (onRun ? bar.querySelector("button") : [...bar.querySelectorAll("button")].pop())?.focus();
}

function onBarClick(e: MouseEvent) {
  // A script on the page can't press these.
  const target = (e.target as Element).closest("button");
  const bar = e.currentTarget as HTMLElement;
  const cell = bar.parentElement;
  const c = cell && cells.get(cell);
  if (!e.isTrusted || !target || !c || dead) return;
  e.preventDefault();
  const key = bar.dataset.key ?? "";
  const handle = posts.get(key)?.author.handle;
  switch (target.dataset.act) {
    case "show":
      opened.add(key);
      break;
    case "unroll":
    case "roll": {
      // Hide on a run puts all of it back, with any post opened from it.
      const unroll = target.dataset.act === "unroll";
      const own = hiddenAt(key, c.path);
      for (const k of own ? runFrom(key, c.path, own, !unroll).keys() : []) {
        if (unroll) unrolled.add(k);
        else for (const set of [unrolled, opened]) set.delete(k);
      }
      break;
    }
    case "hide":
      opened.delete(key);
      break;
    case "not":
      letPost(key, true);
      break;
    case "always":
      if (handle) trustAuthor(handle, true);
      break;
    case "undo":
      if (released.get(key) === "post") letPost(key, false);
      else if (handle) trustAuthor(handle, false);
  }
  sync(cell);
}

// Settings and let-throughs, from this tab, other tabs or the popup. A let-through shows its line
// where the post was hidden; undoing it leaves the post open.

function letPost(id: string, on: boolean) {
  const next = new Set(letThrough);
  if (on) next.add(id);
  else next.delete(id);
  setLetThrough(next);
  void send({ type: "let", id, on });
}

function trustAuthor(handle: string, on: boolean) {
  setSettings({ ...settings, trusted: trusting(settings.trusted, handle, on) });
  guard(trust(handle, on));
}

function setLetThrough(next: Set<string>) {
  for (const id of next) if (!letThrough.has(id) && hiddenHere.get(id)) released.set(id, "post");
  for (const id of letThrough) {
    if (!next.has(id) && released.get(id) === "post") {
      released.delete(id);
      opened.add(id);
    }
  }
  letThrough = next;
  sync();
}

function setSettings(next: Settings) {
  const was = new Set(settings.trusted);
  const now = new Set(next.trusted);
  for (const [id, hid] of hiddenHere) {
    const h = posts.get(id)?.author.handle.toLowerCase();
    if (!h) continue;
    if (hid && now.has(h) && !was.has(h) && !released.has(id)) released.set(id, "author");
    if (!now.has(h) && was.has(h) && released.get(id) === "author") {
      released.delete(id);
      opened.add(id);
    }
  }
  settings = next;
  sync();
  // Posts that were exempt until now may have answers already.
  void lookup(posts.values()).then(pumpSoon);
}

// The popup's list of checked posts

function report(post: Post, { odds, sure, place }: Pick<Checked, "odds" | "sure" | "place">) {
  // By value: a sure thing's odds are a new object on every draw.
  const said = JSON.stringify([odds, place]);
  if (reported.get(post.id) === said) return;
  reported.set(post.id, said);
  const { author } = post;
  outbox.push({
    id: post.id,
    handle: author.handle,
    name: author.name,
    ...(author.avatar?.startsWith(AVATARS) && { avatar: author.avatar }),
    text: post.text.slice(0, 600),
    odds,
    ...(sure && { sure }),
    place,
    at: Date.now(),
  });
  if (outbox.length === 1) {
    setTimeout(() => {
      const entries = outbox;
      outbox = [];
      void send({ type: "checked", entries });
    }, 300);
  }
}

// "Can't read posts on this page": 5 or more drawn posts that match nothing in X's data, and more
// of those than matched ones, or 5 or more on a page with no cells.

let readableTimer: ReturnType<typeof setTimeout> | undefined;

function checkReadable() {
  readableTimer ??= setTimeout(() => {
    readableTimer = undefined;
    let matched = 0;
    let unmatched = strays();
    for (const { c } of drawn) if (c.matched !== undefined) c.matched ? matched++ : unmatched++;
    const now = unmatched >= 5 && unmatched > matched;
    if (now !== unreadable && !dead) {
      unreadable = now;
      void send({ type: "unreadable", value: now });
    }
  }, 1000);
}

function reveal(id: string) {
  for (const { cell, c } of drawn) {
    if (c.key !== id) continue;
    opened.add(id);
    sync(cell);
    cell.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    return true;
  }
  return false;
}

function checkTheme() {
  if (!document.body) return;
  const t = readTheme();
  if (t === theme) return;
  theme = t;
  document.documentElement.dataset.sgTheme = t;
  if (getComputedStyle(document.body).backgroundColor !== "rgba(0, 0, 0, 0)") void send({ type: "theme", theme: t });
}

// Watching the page. Mutation callbacks run before paint, so a remounted cell folds again before
// it's seen.

const observer = new MutationObserver((records) => {
  // Counts and clocks tick all the time. Only elements coming and going, or X taking over a list, change what's drawn.
  if (dead || !records.some((r) => tookOver(r) || [...r.addedNodes, ...r.removedNodes].some((n) => n instanceof Element))) return;
  sync();
  pumpSoon();
  if (!bodyObserved && document.body) {
    bodyObserved = true;
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ["style", "class"] });
    checkTheme();
  }
});
const themeObserver = new MutationObserver(checkTheme);
let bodyObserved = false;

let scrollQueued = false;
function onScroll() {
  if (scrollQueued || dead) return;
  scrollQueued = true;
  setTimeout(() => {
    scrollQueued = false;
    sync();
    pump();
  }, 150);
}

function onMessage(msg: ToTab, _: unknown, reply: (r: unknown) => void) {
  if (dead) return;
  switch (msg.type) {
    case "letThrough":
      return setLetThrough(new Set(msg.ids));
    case "retry":
      waitUntil = 0;
      gaveUp.clear();
      return pumpSoon();
    case "follow":
      return applyFollow(msg.handle, msg.following, false);
    case "ping":
      return reply({ unreadable } satisfies Ping);
    case "reveal":
      return reply(reveal(msg.id));
  }
}

function onSettings(changes: Record<string, chrome.storage.StorageChange>) {
  if (changes.settings && ready) setSettings(readSettings(changes.settings.newValue));
}

const timer = setInterval(() => {
  if (!chrome.runtime?.id) return teardown();
  checkTheme();
  pump();
}, 5000);

/** The extension was updated or removed: put every post back, take every bar away, and stop. */
function teardown() {
  if (dead) return;
  dead = true;
  observer.disconnect();
  themeObserver.disconnect();
  clearInterval(timer);
  document.removeEventListener(EVENT, onResponse);
  removeEventListener("scroll", onScroll, true);
  for (const bar of document.querySelectorAll(".sg-bar")) bar.remove();
  for (const cell of document.querySelectorAll("[data-sg]")) cell.removeAttribute("data-sg");
  delete document.documentElement.dataset.sgTheme;
}

document.addEventListener(EVENT, onResponse);
onEmbedded(receive);
observer.observe(document, { childList: true, subtree: true, attributeFilter: ["style"], attributeOldValue: true });
addEventListener("scroll", onScroll, { capture: true, passive: true });
chrome.runtime.onMessage.addListener(onMessage);
chrome.storage.sync.onChanged.addListener(onSettings);

async function start() {
  const hello = await send<Hello>({ type: "hello" });
  if (dead) return;
  if (!hello) return void setTimeout(start, 1000);
  letThrough = new Set(hello.letThrough);
  // Read last: until this tab is ready it ignores changes, so filtering turned off while the worker woke would be missed.
  const stored = await chrome.storage.sync.get("settings").catch(() => ({}));
  if (dead) return;
  settings = readSettings((stored as { settings?: unknown }).settings);
  viewer = readViewer();
  ready = true;
  sync();
  pumpSoon();
}
guard(start());
