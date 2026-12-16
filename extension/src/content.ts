// Runs in X's pages, in the extension's isolated world. It reads the posts in X's own data, finds
// them on screen, folds junk before it paints, draws the bar, and asks the worker about the rest.
// If the extension is updated or removed under it, it restores plain X and stops.

import { buildInput, displayName, isNsfw, label, midSentence, reason, type Kind, type Odds, type Post } from "./filter";
import { adHidden, anyGroupOn, exempt, judge, mayAsk, sureOdds, type Reader } from "./rules";
import { silhouette } from "./goblin";
import { DEFAULTS, readSettings, trust, trusting } from "./store";
import type { Asked, Checked, Hello, Lookup, Ping, Settings, ToPopup, ToTab, ToWorker } from "./store";
import { beside, CELL, contextOf, EVENT, inScope, joinParents, mergePost, onEmbedded, readCell, readFollow, readPosts, readTheme, readViewer, wanted, type Theme, type Viewer } from "./x";

const MAX_ASKING = 4;
const GAVE_UP_MS = 20_000;
const MAX_POSTS = 4000;
const AVATARS = "https://pbs.twimg.com/";
const GLYPH = silhouette();
const EYE_OFF =
  "M9.9 5.7A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2 2.8M6.6 6.6C3.9 8.3 2.5 12 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 5.4-1.9M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18";

let dead = false;
let ready = false;
let settings: Settings = DEFAULTS;
let letThrough = new Set<string>();
let viewer: Viewer = {};
let path = location.pathname;
// The worker said stop: no key, a rejected key, or filtering off. Until it says retry.
let halted = false;
let unreadable = false;
let theme: Theme | undefined;

const posts = new Map<string, Post>();
const answers = new Map<string, { odds: Odds; context: number }>();
/** The context each post was last looked up in the worker's cache with. */
const looked = new Map<string, number>();
const asking = new Set<string>();
const gaveUp = new Map<string, { at: number; away: boolean }>();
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
  resyncAll();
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
  const drawn = new Set([...cells.values()].map((c) => c.key));
  for (const id of posts.keys()) {
    if (posts.size <= MAX_POSTS) break;
    if (drawn.has(id) || asking.has(id)) continue;
    for (const m of [posts, answers, looked, gaveUp, reported, hiddenHere]) m.delete(id);
    link("", id);
    link(id, "");
  }
}

function applyFollow(handle: string, following: boolean, here: boolean) {
  noteFollow(handle, following);
  if (here) void send({ type: "follow", handle, following });
  resyncAll();
  pumpSoon();
}

// Cached answers come back before most posts are drawn, so they fold before they paint.

async function lookup(list: Post[]) {
  const r = reader();
  const want = list.filter((p) => !sureOdds(p) && !exempt(p, r) && !covered(p) && looked.get(p.id) !== contextOf(p));
  if (!want.length) return;
  for (const p of want) looked.set(p.id, contextOf(p));
  const found = await send<Lookup>({ type: "lookup", posts: want.map((p) => ({ id: p.id, context: contextOf(p) })) });
  if (!found) return void want.forEach((p) => looked.delete(p.id));
  const hits = want.filter((p) => found[p.id]);
  for (const p of hits) answers.set(p.id, { odds: found[p.id]!, context: contextOf(p) });
  if (hits.length) resyncAll();
}

// Asking: posts on screen first, then those drawn below by distance, up to a screen down.

let pumpTimer: ReturnType<typeof setTimeout> | undefined;
const pumpSoon = () => void (pumpTimer ??= setTimeout(pump, 50));

function pump() {
  pumpTimer = undefined;
  if (dead || !ready || halted || !settings.enabled || !anyGroupOn(settings)) return;
  const vh = innerHeight;
  const now = Date.now();
  const r = reader();
  const drawn = new Map<string, DOMRect>();
  for (const [cell, c] of cells) {
    if (!cell.isConnected) {
      cells.delete(cell);
      deferred.delete(cell);
    } else if (c.key && posts.has(c.key)) drawn.set(c.key, cell.getBoundingClientRect());
  }
  // A post scrolled above the screen before its turn leaves the queue until it's back in view.
  const cancel = [...asking].filter((id) => (drawn.get(id)?.bottom ?? 0) <= 0);
  if (cancel.length) {
    for (const id of cancel) asking.delete(id);
    void send({ type: "cancel", ids: cancel });
  }
  const toLookUp: Post[] = [];
  const queue: { post: Post; priority: number }[] = [];
  for (const [id, rect] of drawn) {
    const post = posts.get(id)!;
    const inView = rect.bottom > 0 && rect.top < vh;
    const gave = gaveUp.get(id);
    if (gave) {
      if (!inView) gave.away = true;
      else if (!gave.away && now - gave.at < GAVE_UP_MS) continue;
    }
    if (asking.has(id) || rect.bottom <= 0 || rect.top >= 2 * vh || !mayAsk(post, r, path, covered(post))) continue;
    if (looked.get(id) !== contextOf(post)) toLookUp.push(post);
    else queue.push({ post, priority: inView ? 0 : rect.top - vh });
  }
  if (toLookUp.length) void lookup(toLookUp).then(pumpSoon);
  queue.sort((a, b) => a.priority - b.priority);
  for (const { post, priority } of queue.slice(0, MAX_ASKING - asking.size)) void ask(post, priority);
}

async function ask(post: Post, priority: number) {
  const { id } = post;
  const context = contextOf(post);
  asking.add(id);
  gaveUp.delete(id);
  const res = await send<Asked>({ type: "ask", id, input: buildInput(post), context, priority });
  asking.delete(id);
  if (dead) return;
  if (!res || "gaveUp" in res) gaveUp.set(id, { at: Date.now(), away: false });
  else if ("stopped" in res) halted = true;
  else if ("odds" in res) {
    answers.set(id, { odds: res.odds, context });
    resyncAll();
  }
  pumpSoon();
}

// Matching posts to what's on screen. X recycles cells, so each one's post is read again on
// every change, and nothing left on it earlier is trusted.

interface HiddenView {
  state: "folded" | "open";
  kind: Kind;
  label: string;
  not: string;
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
/** In a run of folded posts, the first is drawn as the `run` and the rest are `tucked` under it. */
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
  /** An ad X labels whose data never came through: X's own label is enough to fold it. */
  ad?: { handle?: string; avatar?: string };
}

interface Shown {
  key?: string;
  view: View;
  sig: string;
  /** The view it should have, which a cell above the screen waits for. */
  want: string;
  bar?: HTMLElement;
  /** Whether the article drawn matched a post from X's data; undefined with no article. */
  matched?: boolean;
}

const cells = new Map<HTMLElement, Shown>();
const deferred = new Set<HTMLElement>();

const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "").slice(0, 24);

function identify(cell: HTMLElement): Target | undefined {
  const drawn = readCell(cell);
  if (!drawn) return;
  const { id } = drawn;
  const post = id ? posts.get(id) : undefined;
  if (post) return { key: post.id, post };
  if (!drawn.ad) return { key: id ?? "" };
  // An ad may show "Ad" in place of a timestamp link: match it by its author and text.
  const handle = drawn.ad.handle?.toLowerCase();
  const text = normalize(drawn.ad.text);
  const ads = handle ? [...posts.values()].filter((p) => p.promoted && p.author.handle.toLowerCase() === handle) : [];
  const ad = ads.find((p) => normalize(p.text) === text) ?? (ads.length === 1 ? ads[0] : undefined);
  if (ad) return { key: ad.id, post: ad };
  const avatar = cell.querySelector<HTMLImageElement>(`img[src^="${AVATARS}profile_images/"]`)?.src;
  return { key: id ?? `ad:${handle}:${text}`, ad: { handle, avatar } };
}

function viewOf(t: Target | undefined): View {
  if (!ready || !t?.key) return NONE;
  if (t.ad) {
    const h = t.ad.handle;
    if (!inScope(path, t.key, true) || !adHidden(h, reader())) return NONE;
    return hidden(t.key, { kind: "sponsored", label: label("sponsored"), not: "", sure: true, nsfw: false, name: h ? `@${h}` : "an advertiser", avatar: t.ad.avatar });
  }
  const post = t.post;
  if (!post) return NONE;
  const why = released.get(post.id);
  if (why) return { state: "released", why, name: displayName(post.author) };
  const judged = judge(post, reader(), path, answers.get(post.id)?.odds);
  if (!judged) return NONE;
  const { verdict: v, sure } = judged;
  report(post, judged);
  hiddenHere.set(post.id, v.hide);
  if (!v.hide || !v.kind) return NONE;
  const avatar = post.author.avatar?.startsWith(AVATARS) ? post.author.avatar : undefined;
  return hidden(post.id, {
    kind: v.kind,
    label: reason(v.kind, v.possibly),
    not: `Not ${midSentence(label(v.kind))}`,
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
  const at = (n: Element | null | undefined) => n && cells.get(n as HTMLElement);
  const up = at(beside(cell, "previousElementSibling"));
  const down = at(beside(cell, "nextElementSibling"));
  if (up !== undefined) link(runKey(up), runKey(c));
  if (down !== undefined) link(runKey(c), runKey(down));
}

/** A hidden post's view, folded or opened, from X's data alone: its cell may be out of the page. */
function hiddenAt(key: string | undefined) {
  const post = key ? posts.get(key) : undefined;
  const view = post && viewOf({ key: post.id, post });
  return view && (view.state === "folded" || view.state === "open") ? view : undefined;
}

const loose = (key: string | undefined) => !!key && unrolled.has(key) && !!hiddenAt(key);
/** Whether a hidden post is in an unrolled run: the reader unrolled it, and another beside it. */
const out = (key: string) => unrolled.has(key) && (loose(before.get(key)) || loose(after.get(key)));

/**
 * A post's view if it's in a run of this kind. A rolled run is folded posts in a row. An unrolled
 * one is the posts the reader unrolled together, and stays one run while they open posts in it.
 */
function member(key: string | undefined, unrolledRun: boolean) {
  const view = hiddenAt(key);
  if (!key || !view) return;
  if (out(key)) return unrolledRun ? view : undefined;
  return !unrolledRun && view.state === "folded" ? view : undefined;
}

/** The run from its first post down. */
function runFrom(key: string, own: HiddenView, unrolledRun: boolean) {
  const run = new Map([[key, own]]);
  let k = after.get(key);
  for (let v = member(k, unrolledRun); k && v && !run.has(k); k = after.get(k), v = member(k, unrolledRun)) run.set(k, v);
  return run;
}

function inRun(key: string, own: HiddenView): View {
  const unrolledRun = out(key);
  if (!unrolledRun && own.state === "open") return own;
  if (member(before.get(key), unrolledRun)) return unrolledRun ? own : TUCKED;
  const run = [...runFrom(key, own, unrolledRun).values()];
  if (run.length === 1) return own;
  const kinds = [...new Set(run.map((v) => v.kind))].map((k, i) => (i ? midSentence(label(k)) : label(k)));
  const head = { count: run.length, kinds: kinds.join(", "), faces: run.slice(0, 3).map(({ nsfw, name, avatar }) => ({ nsfw, name, avatar })) };
  return unrolledRun ? { ...own, head } : { state: "run", ...head };
}

/** No jumps: a post above the screen changes height only when it's next drawn, or back in view. */
const above = (cell: HTMLElement) => cell.getBoundingClientRect().top < 0;

/** Draws one cell, and says whether what it should show changed. */
function draw(cell: HTMLElement, click = false) {
  const t = identify(cell);
  let c = cells.get(cell);
  const moved = !c || c.key !== t?.key;
  if (c && moved) {
    c.bar?.remove();
    cell.removeAttribute("data-sg");
    c = undefined;
  }
  c ??= { key: t?.key, view: NONE, sig: "", want: "" };
  c.matched = t && !!t.post;
  cells.set(cell, c);
  place(cell, c);
  const own = viewOf(t);
  let view = (own.state === "folded" || own.state === "open") && t?.post ? inRun(t.key, own) : own;
  let sig = JSON.stringify(view);
  const changed = moved || sig !== c.want;
  c.want = sig;
  if (c.sig && shape(view) !== shape(c.view) && !click && above(cell)) {
    deferred.add(cell);
    view = c.view;
    sig = c.sig;
  } else deferred.delete(cell);
  const barLost = view.state !== "none" && view.state !== "tucked" && c.bar?.parentElement !== cell;
  if (sig !== c.sig || barLost) render(cell, c, view, click);
  c.view = view;
  c.sig = sig;
  return changed;
}

/** Draws these cells, then every cell if one changed: a run is drawn across its cells. */
function sync(some: Iterable<HTMLElement>, clicked?: HTMLElement) {
  let changed = false;
  for (const cell of some) if (draw(cell, cell === clicked)) changed = true;
  if (changed) for (const cell of document.querySelectorAll<HTMLElement>(CELL)) draw(cell);
  // A post hidden back into the run above it hands the focus to that run's row.
  if (clicked && cells.get(clicked)?.view.state === "tucked") {
    let up = beside(clicked, "previousElementSibling");
    while (up && !cells.get(up as HTMLElement)?.bar) up = beside(up, "previousElementSibling");
    up?.querySelector<HTMLElement>(".sg-bar button")?.focus();
  }
}

function resyncAll() {
  if (dead) return;
  sync(document.querySelectorAll<HTMLElement>(CELL));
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

/** A run's row. Rolled up it says Show; unrolled it stays above its posts' rows and says Hide. */
function runRow(head: Head, act: "unroll" | "roll") {
  const row = button(act, "", "sg-row");
  const col = el("span", "sg-col");
  for (const f of head.faces) {
    const ring = el("span", "sg-ring");
    ring.append(face(f));
    col.append(ring);
  }
  const what = el("span", "sg-what");
  what.append(el("b", "", `${head.count} hidden posts`), ` · ${head.kinds}`);
  row.append(col, what, el("span", "sg-link", act === "unroll" ? "Show" : "Hide"));
  return row;
}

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
    const row = button("show", "", "sg-row");
    const col = el("span", "sg-col");
    col.append(face(view));
    const what = el("span", "sg-what");
    what.append(el("b", "", view.label), ` from ${view.name}`);
    row.append(col, what, el("span", "sg-link", "Show"));
    parts.push(row);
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
        links.append(button("not", view.not, "sg-quiet"), button("always", `Always show ${view.name}`, "sg-quiet"));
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
  if (!e.isTrusted || !target || dead) return;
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
      const own = hiddenAt(key);
      for (const k of own ? runFrom(key, own, !unroll).keys() : []) {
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
  const cell = bar.parentElement;
  if (cell) sync([cell], cell);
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
  resyncAll();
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
  const wasAsking = settings.enabled && anyGroupOn(settings);
  settings = next;
  if (!wasAsking && settings.enabled && anyGroupOn(settings)) halted = false;
  resyncAll();
  pumpSoon();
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
// of those than matched ones.

let readableTimer: ReturnType<typeof setTimeout> | undefined;

function checkReadable() {
  readableTimer ??= setTimeout(() => {
    readableTimer = undefined;
    let matched = 0;
    let unmatched = 0;
    for (const [cell, c] of cells) if (cell.isConnected && c.matched !== undefined) c.matched ? matched++ : unmatched++;
    const now = unmatched >= 5 && unmatched > matched;
    if (now !== unreadable && !dead) {
      unreadable = now;
      void send({ type: "unreadable", value: now });
    }
  }, 1000);
}

function reveal(id: string) {
  for (const [cell, c] of cells) {
    if (c.key !== id || !cell.isConnected) continue;
    opened.add(id);
    sync([cell], cell);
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

const ours = (n: Node) => !!(n instanceof Element ? n : n.parentElement)?.closest(".sg-bar");

const observer = new MutationObserver((records) => {
  if (dead) return;
  if (location.pathname !== path) {
    // X is a single-page app: scope is checked again on every navigation.
    path = location.pathname;
    resyncAll();
  }
  const touched = new Set<HTMLElement>();
  let lost = false;
  for (const r of records) {
    if (r.type === "attributes") lost = true;
    if (ours(r.target)) continue;
    const cell = (r.target instanceof Element ? r.target : r.target.parentElement)?.closest<HTMLElement>(CELL);
    if (cell) touched.add(cell);
    // A cell X takes out leaves its neighbors next to each other.
    for (const n of r.removedNodes) if (n instanceof HTMLElement && (n.matches(CELL) || n.querySelector(CELL))) lost = true;
    for (const n of r.addedNodes) {
      if (!(n instanceof HTMLElement) || ours(n)) continue;
      if (n.matches(CELL)) touched.add(n);
      else for (const c of n.querySelectorAll<HTMLElement>(CELL)) touched.add(c);
    }
  }
  if (lost) resyncAll();
  else sync(touched);
  if (touched.size) {
    checkReadable();
    pumpSoon();
  }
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
    sync([...deferred].filter((cell) => !cell.isConnected || !above(cell)));
    pump();
  }, 150);
}

function onMessage(msg: ToTab, _: unknown, reply: (r: unknown) => void) {
  if (dead) return;
  switch (msg.type) {
    case "letThrough":
      return setLetThrough(new Set(msg.ids));
    case "retry":
      halted = false;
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
  try {
    chrome.runtime.onMessage.removeListener(onMessage);
    chrome.storage.sync.onChanged.removeListener(onSettings);
  } catch {}
}

document.addEventListener(EVENT, onResponse);
onEmbedded(receive);
observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-virtualized"] });
addEventListener("scroll", onScroll, { capture: true, passive: true });
chrome.runtime.onMessage.addListener(onMessage);
chrome.storage.sync.onChanged.addListener(onSettings);

async function start() {
  const [hello, stored] = await Promise.all([send<Hello>({ type: "hello" }), chrome.storage.sync.get("settings").catch(() => ({}))]);
  if (dead) return;
  if (!hello) return void setTimeout(start, 1000);
  letThrough = new Set(hello.letThrough);
  settings = readSettings((stored as { settings?: unknown }).settings);
  viewer = readViewer();
  ready = true;
  resyncAll();
  pumpSoon();
}
guard(start());
