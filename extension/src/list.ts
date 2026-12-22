// The popup's hidden list: posts grouped under their group's name, each row drawn in place by post
// id with its menu. popup.ts decides what's listed and what each action does. Also the DOM helpers
// the popup shares.

import { displayName, GROUP_IDS, GROUPS, isNsfw, KINDS, label, midSentence } from "./filter";
import type { Group, Kind } from "./filter";
import type { Checked } from "./store";

export interface Row {
  entry: Checked;
  kind: Kind;
}

const PAGE = 50;
const STAGGERED = 10;

export const ICONS = {
  check: "M5 12.5l4.5 4.5L19 7.5",
  trust: "M15 19.5c0-3-2.7-5.5-6-5.5s-6 2.5-6 5.5M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM19 8v6M16 11h6",
  eyeOff: "M9.9 5.7A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2 2.8M6.6 6.6C3.9 8.3 2.5 12 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 5.4-1.9M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18",
  close: "M7 7l10 10M17 7 7 17",
};
export const icon = (d: string, size: number, stroke = 2) =>
  `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" stroke-width="${stroke}" aria-hidden="true"><path d="${d}"/></svg>`;
const DOTS = `<svg width="16" height="4" viewBox="0 0 16 4" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><rect width="4" height="4"/><rect x="6" width="4" height="4"/><rect x="12" width="4" height="4"/></svg>`;

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Writes only what changed, so live updates don't disturb what the reader is doing. */
export function setText(e: Element, text: string) {
  if (e.textContent !== text) e.textContent = text;
}

let actions: { show(row: Row): void; release(row: Row, why: "post" | "author"): void };
export const wire = (a: typeof actions) => void (actions = a);

// Menus: one open at a time. It opens with its first item focused, the arrow keys move between
// items, and Escape, a click outside or a choice closes it, with focus back on its button. A closed
// menu is taken out of the page, so it never stretches the list or the popup.

// Clicks in `anchor` are the opener's to handle.
let menu: { el: HTMLElement; button: HTMLElement; anchor: HTMLElement } | undefined;
const items = (m: HTMLElement) => [...m.querySelectorAll<HTMLElement>("[role^=menuitem]:not([hidden])")];

function openMenu(m: HTMLElement, button: HTMLElement, anchor: HTMLElement, flip?: (height: number) => boolean) {
  closeMenu();
  document.body.append(m);
  anchor.classList.add("menu-open");
  m.classList.toggle("up", flip?.(m.offsetHeight) ?? false);
  // Settle the closed style first, so the transition starts from the side the menu opens to.
  void m.offsetHeight;
  m.classList.add("open");
  menu = { el: m, button, anchor };
  button.setAttribute("aria-expanded", "true");
  items(m)[0]?.focus();
}

export function closeMenu() {
  if (!menu) return;
  const { el: m, button, anchor } = menu;
  menu = undefined;
  // Focus goes back to the button unless the reader has already put it somewhere else.
  const focusLost = m.contains(document.activeElement) || document.activeElement === document.body;
  // At once: a row menu pinned to a row that's gone would jump while it faded.
  m.classList.remove("open", "up");
  m.remove();
  anchor.classList.remove("menu-open");
  button.setAttribute("aria-expanded", "false");
  if (focusLost && button.isConnected) button.focus();
}

document.addEventListener("keydown", (e) => {
  if (!menu) return;
  const all = items(menu.el);
  const i = all.indexOf(document.activeElement as HTMLElement);
  const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
  if (to !== undefined) {
    e.preventDefault();
    all[(to + all.length) % all.length]?.focus();
  } else if (e.key === "Escape") {
    // Instead of closing the popup.
    e.preventDefault();
    closeMenu();
  } else if (e.key === "Tab") closeMenu();
});
document.addEventListener("click", (e) => menu && !menu.el.contains(e.target as Node) && !menu.anchor.contains(e.target as Node) && closeMenu(), true);
// The pointer moves focus, so one item is highlighted at a time.
document.addEventListener("pointermove", (e) => {
  const item = (e.target as Element).closest?.<HTMLElement>("[role^=menuitem]");
  if (item && menu?.el.contains(item) && item !== document.activeElement) item.focus();
});

const list = $("rows");
const scroller = $("scroller");
const more = $("more");
// Rows by post id, and groups' heads by group, which never looks like an id.
const drawnEls = new Map<string, HTMLLIElement>();
const drawn = new Map<string, Row>();
const failedAvatars = new Set<string>();
let firstList = true;
let all: Row[] | undefined;
let limit = PAGE;

/**
 * `rows`, newest first, is undefined with no list, and empty while something stands in its place.
 * Groups keep the settings' order, so each is always in the same place and a post hidden while the
 * popup is open joins the top of its own group.
 */
export function renderList(rows: Row[] | undefined) {
  all = rows;
  setText($("title"), all ? "Hidden lately" : "Slop Goblin");
  const groups = new Map<Group, Row[]>(GROUP_IDS.map((g) => [g, []]));
  for (const r of all ?? []) groups.get(KINDS[r.kind].group)!.push(r);
  draw([...groups].filter(([, rs]) => rs.length));
  more.hidden = (all?.length ?? 0) <= limit;
}

const rowMenu = el("div", "menu row-menu");
rowMenu.setAttribute("role", "menu");
for (const [act, d] of [["not", ICONS.check], ["always", ICONS.trust]] as const) {
  const b = el("button");
  b.setAttribute("role", "menuitem");
  b.tabIndex = -1;
  b.dataset.act = act;
  b.innerHTML = `<span class="mi">${icon(d, 16)}</span><span class="ml"></span>`;
  rowMenu.append(b);
}

function makeRow(id: string) {
  const li = el("li", "row");
  li.dataset.id = id;
  const body = el("div", "bd");
  body.tabIndex = 0;
  body.setAttribute("role", "button");
  body.title = "Show in feed";
  body.append(el("div", "nm"), el("div", "tx"));
  const button = el("button", "more");
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  button.innerHTML = DOTS;
  li.append(el("span", "av"), body, button);
  drawnEls.set(id, li);
  return li;
}

/** A hue for an initial, the same for an author every time. */
const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.codePointAt(0)!) % 360, 7);

function fillFace(face: HTMLElement, row: Row) {
  const { entry } = row;
  const name = displayName(entry);
  const avatar = entry.avatar && !failedAvatars.has(entry.id) ? entry.avatar : undefined;
  const look = isNsfw(row.kind) ? "nsfw" : avatar ? `img:${avatar}` : `initial:${name}`;
  if (face.dataset.look === look) return;
  face.dataset.look = look;
  face.classList.toggle("nsfw", look === "nsfw");
  face.style.removeProperty("--h");
  if (look === "nsfw") {
    face.innerHTML = icon(ICONS.eyeOff, 15);
  } else if (avatar) {
    const img = el("img");
    img.alt = "";
    img.src = avatar;
    img.onerror = () => {
      failedAvatars.add(entry.id);
      fillFace(face, row);
    };
    face.replaceChildren(img);
  } else {
    face.style.setProperty("--h", String(hue(entry.handle.toLowerCase())));
    face.replaceChildren([...name.replace(/^@/, "")][0]?.toUpperCase() ?? "");
  }
}

function fillRow(li: HTMLLIElement, row: Row) {
  const { entry, kind } = row;
  const name = displayName(entry);
  fillFace(li.querySelector(".av")!, row);
  setText(li.querySelector(".nm")!, name);
  const text = li.querySelector(".tx")!;
  setText(text, isNsfw(kind) ? "Text hidden" : entry.text || "Media only");
  text.classList.toggle("empty", isNsfw(kind) || !entry.text);
  const button = li.querySelector<HTMLElement>(".more")!;
  button.setAttribute("aria-label", `Actions for ${name}`);
  // Ads and betting brands' own posts have nothing to argue with.
  button.hidden = !!entry.sure;
  if (rowMenu.parentElement === li) fillMenu(row);
}

function fillMenu({ entry, kind }: Row) {
  const [not, always] = rowMenu.children as unknown as HTMLElement[];
  setText(not!.lastElementChild!, `Not ${midSentence(label(kind))}`);
  setText(always!.lastElementChild!, `Always show ${displayName(entry)}`);
}

function head(g: Group, count: number) {
  let h = drawnEls.get(g);
  if (!h) {
    h = el("li", `grp gc g-${g}`);
    h.append(el("span", "", GROUPS[g].name), el("span", "n"));
    drawnEls.set(g, h);
  }
  setText(h.lastElementChild!, String(count));
  return h;
}

/** Draws the first `limit` posts under their groups' heads. What stays is updated in place and never moved. */
function draw(groups: [Group, Row[]][]) {
  const items: HTMLLIElement[] = [];
  drawn.clear();
  let left = limit;
  for (const [g, rs] of groups) {
    if (left <= 0) break;
    items.push(head(g, rs.length));
    for (const r of rs.slice(0, left)) {
      drawn.set(r.entry.id, r);
      const li = drawnEls.get(r.entry.id) ?? makeRow(r.entry.id);
      fillRow(li, r);
      items.push(li);
    }
    left -= rs.length;
  }
  // Removed first, so what stays is never moved, and keeps focus and its menu.
  const keep = new Set(items);
  for (const [key, li] of drawnEls) {
    if (keep.has(li)) continue;
    if (menu?.anchor === li) closeMenu();
    li.remove();
    drawnEls.delete(key);
  }
  let cursor = list.firstElementChild;
  items.forEach((li, i) => {
    // What's there when the popup opens arrives in a short stagger; later rows just appear.
    if (firstList && i < STAGGERED && !li.isConnected) {
      li.classList.add("enter");
      li.style.setProperty("--i", String(i));
      li.addEventListener("animationend", () => li.classList.remove("enter"), { once: true });
    }
    if (li === cursor) cursor = cursor.nextElementSibling;
    else list.insertBefore(li, cursor);
  });
  if (items.length) firstList = false;
}

export const focusRow = (id: string) => drawnEls.get(id)?.querySelector<HTMLElement>(".more")?.focus();

new IntersectionObserver(
  ([e]) => {
    if (!e?.isIntersecting || more.hidden) return;
    limit += PAGE;
    renderList(all);
  },
  { root: scroller, rootMargin: "300px" },
).observe(more);

function openRowMenu(li: HTMLLIElement, row: Row) {
  fillMenu(row);
  // Below the button, or above it when the popup ends first and there's more room there.
  openMenu(rowMenu, li.querySelector<HTMLElement>(".more")!, li, (height) => {
    const below = innerHeight - 8 - rowMenu.getBoundingClientRect().top;
    return height > below && li.getBoundingClientRect().top > below;
  });
}

list.onclick = (e) => {
  const li = (e.target as Element).closest<HTMLLIElement>(".row");
  const row = li && drawn.get(li.dataset.id!);
  if (!li || !row) return;
  if (!(e.target as Element).closest(".more")) actions.show(row);
  else if (menu?.anchor === li) closeMenu();
  else openRowMenu(li, row);
};

list.onkeydown = (e) => {
  if ((e.key !== "Enter" && e.key !== " ") || !(e.target as Element).matches(".bd")) return;
  e.preventDefault();
  (e.target as HTMLElement).click();
};

rowMenu.onclick = (e) => {
  const act = (e.target as Element).closest<HTMLElement>("[data-act]")?.dataset.act;
  const row = menu && drawn.get(menu.anchor.dataset.id!);
  if (!act || !row) return;
  closeMenu();
  actions.release(row, act === "not" ? "post" : "author");
};
