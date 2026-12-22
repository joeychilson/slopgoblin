// The popup: setup, home, settings and notices. Chrome builds it afresh each time it opens. It draws
// what's in storage, and keeps nothing else but the view, the tab and an Undo.

import { decide, displayName, DOLLARS_PER_TOKEN, GROUP_IDS, GROUPS, UNREACHABLE } from "./filter";
import type { Group, Strictness } from "./filter";
import { $, closeMenu, el, focusRow, icon, ICONS, renderList, setText, wire, type Row } from "./list";
import { listed } from "./rules";
import * as store from "./store";
import type { Checked, Ping, Settings, Status, ToPopup, ToTab } from "./store";
import type { Theme } from "./x";

/** The active tab: X with the content script, X opened before the extension, or anything else. */
type Tab = { kind: "x"; id: number; unreadable: boolean } | { kind: "stale"; id: number } | { kind: "other" };

// Keep in sync with the table in ../README.md and TRADE in ../site/public/index.html.
const LEVELS: Record<Strictness, string> = {
  relaxed: "Hides 69% of junk, and 1% of real posts by mistake.",
  balanced: "Hides 81% of junk, and 4% of real posts by mistake.",
  strict: "Hides 91% of junk, and 10% of real posts by mistake.",
};
const STRICTNESS = Object.keys(LEVELS) as Strictness[];
const UNDO_MS = 5000;

let view: "home" | "settings" = "home";
let undo: { entry: Checked; why: "post" | "author" } | undefined;
let tab: Tab = { kind: "other" };

/** What's in storage, by key. */
const stored: Record<string, unknown> = Object.assign(
  ...(await Promise.all([
    chrome.storage.sync.get("settings"),
    chrome.storage.local.get(["apiKey", "letThrough", "notSlop", "usage", "siteTheme"]),
    chrome.storage.session.get(["status", "checked", "seenAt"]),
    findTab(),
  ])),
);
let data = read();

function read() {
  const settings = store.readSettings(stored.settings);
  const letThrough = store.readLetThrough(stored.letThrough, stored.notSlop);
  const released = new Set(Object.keys(letThrough));
  const checked = (stored.checked as Checked[] | undefined) ?? [];
  const rows: Row[] = checked.flatMap((entry) => {
    const kind = listed(entry, settings, released)?.kind;
    return kind ? [{ entry, kind }] : [];
  });
  const status = (stored.status as Status | undefined) ?? {};
  return { settings, letThrough, checked, rows, status, keyEnd: (stored.apiKey as string | undefined)?.slice(-4), usage: store.readUsage(stored.usage) };
}

/** Draws a change: the reader's own at once, before it's stored, and then whatever storage reports. */
function put(changes: Record<string, unknown>) {
  const had = data.keyEnd;
  Object.assign(stored, changes);
  data = read();
  if (data.keyEnd !== had) view = "home";
  render();
  if (had && !data.keyEnd) keyInput.focus();
}

/** Merged into what's stored by then, so a tab's change made at the same moment isn't lost. */
function change(to: (s: Settings) => Partial<Settings>) {
  void store.updateSettings(to);
  put({ settings: { ...data.settings, ...to(data.settings) } });
}
const trust = (handle: string, on: boolean) => change(({ trusted }) => ({ trusted: store.trusting(trusted, handle, on) }));

async function findTab() {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  // Without the tabs permission, only x.com tabs show their address.
  if (active?.id === undefined || !active.url?.startsWith("https://x.com/")) return void (tab = { kind: "other" });
  const { id, status } = active;
  const guess = { kind: "x" as const, id, unreadable: false };
  tab = guess;
  // The tab answers only when X's page is free, which takes a few milliseconds, or seconds when it's
  // busy. Past 200 ms the popup goes on as if the tab is fine, and corrects itself when the answer comes.
  const answer = chrome.tabs.sendMessage(id, { type: "ping" } satisfies ToTab).then(
    (ping: Ping | undefined) => void (guess.unreadable = !!ping?.unreadable),
    // An X tab still loading, or reloaded since, isn't a stale one.
    () => void (status === "complete" && tab === guess && (tab = { kind: "stale", id })),
  );
  if (await Promise.race([answer, new Promise((ok) => setTimeout(ok, 200, "late"))])) void answer.then(renderHome);
}

/** In place when the active tab has it drawn, or in a new tab. */
async function showInFeed(entry: Checked) {
  if (tab.kind === "x") {
    const shown = await chrome.tabs.sendMessage(tab.id, { type: "reveal", id: entry.id } satisfies ToTab).catch(() => false);
    if (shown) return;
  }
  await chrome.tabs.create({ url: `https://x.com/${entry.handle}/status/${entry.id}` });
}

/** One test request whose post text is "Hello". The key is saved only if Google takes it. */
async function connect(key: string): Promise<string | undefined> {
  for (let attempt = 0; ; attempt++) {
    const a = await decide([{ type: "text", text: "Hello" }], key);
    // A rate-limited answer still means the key works.
    if (a.kind === "judged" || a.kind === "refused" || a.kind === "wait") break;
    // Google sometimes rejects a good key for a few seconds.
    if (a.kind === "bad-key" && attempt === 0) {
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    if (a.kind === "bad-key") return "Google rejected this key. Check that you copied all of it.";
    if (a.kind === "failed" && a.message === UNREACHABLE) return "Couldn’t reach Google. Check your connection and try again.";
    return `Google returned an error: ${a.message}`;
  }
  await store.setKey(key);
}

// The goblin: asleep while filtering is off, eyes covered while a key is typed, and a chomp for
// each newly hidden post. One in the header, one in Setup's hero.

const goblins = document.querySelectorAll<HTMLElement>(".gob");

function renderGoblin() {
  const face = data.keyEnd ? (data.settings.enabled ? "idle" : "asleep") : keyInput.value ? "shy" : "idle";
  for (const g of goblins) g.dataset.face = face;
}

function chomp() {
  for (const g of goblins) {
    if (g.dataset.face !== "idle") continue;
    g.classList.remove("chomping");
    void g.offsetWidth;
    g.classList.add("chomping");
  }
  seen();
}
const seen = () => void chrome.storage.session.set({ seenAt: Date.now() });
for (const g of goblins) g.addEventListener("animationend", () => g.classList.remove("chomping"));

const views = $("views");
const keyInput = $<HTMLInputElement>("key");

function render() {
  const setup = !data.keyEnd;
  // X's light theme draws the popup light; dim and dark draw it dark. Until X is seen, the system's.
  document.documentElement.dataset.theme = (stored.siteTheme as Theme | undefined) ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  $("setup").hidden = !setup;
  views.hidden = setup;
  views.dataset.view = view;
  $("home").inert = view === "settings";
  $("settings").inert = view === "home";
  renderGoblin();
  if (!setup) {
    renderHome();
    renderSettings();
  }
}

function go(to: typeof view) {
  closeMenu();
  view = to;
  render();
  (view === "settings" ? $("back") : $("to-settings")).focus();
}

$("to-settings").onclick = () => go("settings");
$("back").onclick = () => go("home");
$("filtering").onclick = () => change(({ enabled }) => ({ enabled: !enabled }));

const connectButton = $<HTMLButtonElement>("connect-button");
const keyError = $("key-error");
let checking = false;

function renderSetup() {
  connectButton.disabled = checking || !keyInput.value.trim();
  setText(connectButton, checking ? "Checking key…" : "Connect");
  keyInput.setAttribute("aria-invalid", String(!keyError.hidden));
  if (keyError.hidden) keyInput.removeAttribute("aria-describedby");
  else keyInput.setAttribute("aria-describedby", "key-error");
}

keyInput.oninput = () => {
  renderGoblin();
  renderSetup();
};

$("connect").onsubmit = async (e) => {
  e.preventDefault();
  const key = keyInput.value.trim();
  checking = true;
  keyError.hidden = true;
  renderSetup();
  const error = await connect(key);
  checking = false;
  keyError.hidden = !error;
  setText(keyError, error ?? "");
  if (!error) keyInput.value = "";
  renderSetup();
};

// Home: the title, one notice at most, the list or what stands in its place, and strictness

let countdown: ReturnType<typeof setInterval> | undefined;

function notice(): { title?: string; text: string; replace?: boolean } | undefined {
  const { status, settings } = data;
  if (status.badKey) return { title: "Google rejected your API key.", text: status.badKey, replace: true };
  if (tab.kind === "x" && tab.unreadable) return { text: "Can’t read posts on this page. X probably changed its layout. Posts stay visible until Slop Goblin is updated." };
  if (!settings.enabled) return;
  const wait = Math.ceil(((status.pausedUntil ?? 0) - Date.now()) / 1000);
  if (wait > 0) return { text: `Gemini rate limit reached. Checking resumes in ${wait}s. Free API keys have tight per-minute limits.` };
  if (status.offline) return { text: "Can’t reach Gemini. Posts will be checked when the connection is back." };
  if (status.error) return { title: "Gemini returned an error.", text: status.error };
}

function renderNotice() {
  const n = notice();
  $("notice").hidden = !n;
  setText($("notice-title"), n?.title ?? "");
  $("notice-title").hidden = !n?.title;
  setText($("notice-text"), n?.text ?? "");
  $("notice-replace").hidden = !n?.replace;
  // The rate-limit countdown ticks every second and the notice goes at zero.
  const paused = (data.status.pausedUntil ?? 0) > Date.now();
  if (paused && !countdown) countdown = setInterval(renderNotice, 1000);
  if (!paused && countdown) countdown = void clearInterval(countdown);
}

function place(): { text: string; button?: string; act?: () => void } | undefined {
  const t = tab;
  if (t.kind === "stale") return { text: "Reload to start. This tab was open before Slop Goblin was.", button: "Reload tab", act: () => chrome.tabs.reload(t.id) };
  if (t.kind === "other" && !data.checked.length)
    return { text: "Not on X. Open X and the goblin starts checking posts.", button: "Open x.com", act: () => chrome.tabs.create({ url: "https://x.com/home" }) };
  if (!data.rows.length && !undo) return { text: "Nothing hidden yet. Posts get checked as you scroll." };
}

function renderHome() {
  renderNotice();
  const { enabled, strictness } = data.settings;
  $("filtering").setAttribute("aria-checked", String(enabled));
  $("off").hidden = enabled;
  $("on").hidden = !enabled;
  const p = place();
  renderList(enabled ? (p ? [] : data.rows) : undefined);
  if (!enabled) return;
  const levels = $("levels");
  levels.style.setProperty("--level", String(STRICTNESS.indexOf(strictness)));
  for (const b of levels.querySelectorAll<HTMLButtonElement>("button")) b.setAttribute("aria-pressed", String(b.dataset.level === strictness));
  setText($("level-line"), LEVELS[strictness]);
  $("place").hidden = !p;
  $("scroller").hidden = !!p;
  setText($("place-text"), p?.text ?? "");
  $("place-button").hidden = !p?.button;
  setText($("place-button"), p?.button ?? "");
  $("place-button").onclick = p?.act ?? null;
  renderUndo();
}

$("levels").onclick = (e) => {
  const level = (e.target as Element).closest<HTMLButtonElement>("button")?.dataset.level as Strictness | undefined;
  if (level) change(() => ({ strictness: level }));
};
$("notice-replace").onclick = $("replace").onclick = () => void store.removeKey();
wire({ show: (row) => void showInFeed(row.entry), release });

// Letting a post through or always showing its author takes it off the list, with one Undo bar
// for 5 s, held while pointed at or focused.

function release({ entry }: Row, why: "post" | "author") {
  undo = { entry, why };
  armUndo();
  setReleased(entry, why, true);
  $("undo-button").focus();
}

function setReleased(entry: Checked, why: "post" | "author", on: boolean) {
  if (why === "author") return trust(entry.handle, on);
  void store.letThrough(entry.id, on);
  const { [entry.id]: _, ...others } = data.letThrough;
  put({ letThrough: on ? { ...others, [entry.id]: Date.now() } : others, notSlop: undefined });
}

let undoTimer: ReturnType<typeof setTimeout> | undefined;
const hold = () => clearTimeout(undoTimer);
function armUndo() {
  hold();
  undoTimer = setTimeout(() => {
    undo = undefined;
    renderHome();
  }, UNDO_MS);
}

function renderUndo() {
  $("undo").hidden = !undo;
  if (undo) setText($("undo-text"), undo.why === "post" ? "This post won’t be hidden again" : `Posts from ${displayName(undo.entry)} will always show`);
}

const undoBar = $("undo");
// Checked a tick later, when focus has landed: the window losing focus isn't the reader leaving.
const letGo = () => setTimeout(() => !undoBar.contains(document.activeElement) && !undoBar.matches(":hover") && armUndo());
undoBar.onpointerenter = hold;
undoBar.onpointerleave = letGo;
undoBar.addEventListener("focusin", hold);
undoBar.addEventListener("focusout", letGo);
$("undo-button").onclick = () => {
  const { entry, why } = undo!;
  undo = undefined;
  setReleased(entry, why, false);
  focusRow(entry.id);
};

const groupSwitches = new Map<Group, HTMLButtonElement>();
for (const g of GROUP_IDS) {
  const li = el("li", `gc g-${g}`);
  const words = el("span", "words");
  words.append(el("b", "", GROUPS[g].name), el("span", "", GROUPS[g].describes));
  const toggle = el("button", "sw");
  toggle.setAttribute("role", "switch");
  toggle.setAttribute("aria-label", GROUPS[g].name);
  toggle.append(el("i"));
  toggle.onclick = () => change(({ groups }) => ({ groups: { ...groups, [g]: !groups[g] } }));
  li.append(el("i", "sq"), words, toggle);
  $("groups").append(li);
  groupSwitches.set(g, toggle);
}

function renderSettings() {
  const { groups, trusted } = data.settings;
  for (const [g, toggle] of groupSwitches) {
    toggle.setAttribute("aria-checked", String(groups[g]));
    toggle.parentElement!.classList.toggle("off", !groups[g]);
  }
  const chips = $("chips");
  const have = [...chips.children].map((c) => (c as HTMLElement).dataset.handle);
  if (have.join() !== trusted.join()) {
    chips.replaceChildren(
      ...trusted.map((h) => {
        const li = el("li");
        li.dataset.handle = h;
        const chip = el("button", "chip", `@${h}`);
        chip.setAttribute("aria-label", `Remove @${h}`);
        chip.insertAdjacentHTML("beforeend", icon(ICONS.close, 13, 2.4));
        li.append(chip);
        return li;
      }),
    );
  }
  $("no-chips").hidden = trusted.length > 0;
  setText($("key-end"), data.keyEnd ?? "");
  const { posts, tokens } = data.usage;
  $("usage").hidden = !posts;
  const dollars = tokens * DOLLARS_PER_TOKEN;
  const cost = dollars < 0.01 ? "under 1¢" : dollars < 1 ? `about ${Math.round(dollars * 100)}¢` : `about $${dollars.toFixed(2)}`;
  setText($("usage"), `${posts.toLocaleString("en-US")} ${posts === 1 ? "post" : "posts"} checked this month: ${cost} on a paid key, nothing on a free one.`);
}

$("chips").onclick = (e) => {
  const li = (e.target as Element).closest<HTMLElement>("li");
  const handle = li?.dataset.handle;
  if (!li || !handle) return;
  // Focus moves to the chip that takes its place, or to the section when none are left.
  const i = [...$("chips").children].indexOf(li);
  trust(handle, false);
  const chips = $("chips").querySelectorAll<HTMLElement>(".chip");
  (chips[i] ?? chips[i - 1] ?? $("trusted-title")).focus();
};

// Live updates from storage, the worker and the active tab

chrome.storage.onChanged.addListener((changes) => {
  const before = new Set(data.checked.map((e) => e.id));
  put(Object.fromEntries(Object.entries(changes).map(([key, { newValue }]) => [key, newValue])));
  // A post newly hidden while the popup is open.
  if (data.rows.some((r) => !before.has(r.entry.id))) chomp();
});

chrome.runtime.onMessage.addListener((msg: ToPopup, sender) => {
  if (msg.type !== "unreadable" || tab.kind !== "x" || sender.tab?.id !== tab.id) return;
  tab.unreadable = msg.value;
  renderNotice();
});

chrome.tabs.onUpdated.addListener(async (id, change) => {
  if (!change.status || !("id" in tab) || id !== tab.id) return;
  await findTab();
  renderHome();
});

render();
renderSetup();
// It chomps once on opening if something was hidden since it last opened.
if (data.rows.some((r) => r.entry.at > ((stored.seenAt as number | undefined) ?? 0))) chomp();
else seen();
