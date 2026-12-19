// The popup: setup, home, settings and notices. Chrome builds it afresh each time it opens, so it
// reads storage and the active tab first and draws once, straight from them.

import { decide, displayName, DOLLARS_PER_TOKEN, GROUP_IDS, GROUPS, UNREACHABLE } from "./filter";
import type { Group, Strictness } from "./filter";
import { goblin, wordmark } from "./goblin";
import { $, closeMenu, el, focusRow, icon, ICONS, renderList, setText, wire, type Row } from "./list";
import { listed } from "./rules";
import * as store from "./store";
import type { Checked, Ping, Settings, Status, ToPopup, ToTab } from "./store";
import type { Theme } from "./x";

/** The active tab: X with the content script, X opened before the extension, or anything else. */
type Tab = { kind: "x"; id: number; unreadable: boolean } | { kind: "stale"; id: number } | { kind: "other" };

interface Undo {
  entry: Checked;
  why: "post" | "author";
  name: string;
  /** Seen in storage, so its disappearing from there means it was undone elsewhere. */
  stored: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

// Keep in sync with the table in ../README.md and TRADE in ../site/public/index.html.
const LEVELS: Record<Strictness, string> = {
  relaxed: "Hides 69% of junk and 1 in 100 real posts.",
  balanced: "Hides 81% of junk and 4 in 100 real posts.",
  strict: "Hides 91% of junk and 10 in 100 real posts.",
};
const STRICTNESS = Object.keys(LEVELS) as Strictness[];
const UNDO_MS = 5000;

const state = {
  view: "home" as "home" | "settings",
  keyEnd: undefined as string | undefined,
  settings: store.DEFAULTS as Settings,
  letThrough: new Set<string>(),
  checked: [] as Checked[],
  status: {} as Status,
  usage: store.readUsage(undefined),
  tab: { kind: "other" } as Tab,
  undo: undefined as Undo | undefined,
  typing: false,
};

const lastFour = (key: unknown) => (typeof key === "string" && key ? key.slice(-4) : undefined);

function rows(): Row[] {
  return state.checked.flatMap((entry) => {
    const v = listed(entry, state.settings, state.letThrough);
    return v?.kind ? [{ entry, kind: v.kind }] : [];
  });
}

async function activeTab(): Promise<Tab> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  // Without the tabs permission, only x.com tabs show their address.
  if (tab?.id === undefined || !tab.url?.startsWith("https://x.com/")) return { kind: "other" };
  const id = tab.id;
  // The tab answers only when X's page is free, which takes a few milliseconds, or seconds when it's
  // busy. Past 200 ms the popup goes on as if the tab is fine, and corrects itself when the answer comes.
  const guess: Tab = { kind: "x", id, unreadable: false };
  const answer = chrome.tabs.sendMessage(id, { type: "ping" } satisfies ToTab).then(
    (ping: Ping | undefined): Tab => ({ kind: "x", id, unreadable: !!ping?.unreadable }),
    // An X tab still loading has no content script yet; that isn't a stale one.
    (): Tab => (tab.status === "complete" ? { kind: "stale", id } : guess),
  );
  const first = await Promise.race([answer, new Promise<Tab>((ok) => setTimeout(ok, 200, guess))]);
  if (first === guess)
    void answer.then((t) => {
      if (state.tab !== guess) return;
      state.tab = t;
      renderHome();
    });
  return first;
}

/** Each change shows at once, then is merged into what's stored, so a tab's change made at the same moment isn't lost. */
function saveSettings(change: Partial<Settings>) {
  state.settings = { ...state.settings, ...change };
  void store.updateSettings(() => change);
  render();
}

function trust(handle: string, on: boolean) {
  state.settings = { ...state.settings, trusted: store.trusting(state.settings.trusted, handle, on) };
  void store.trust(handle, on);
}

function letThrough(id: string, on: boolean) {
  if (on) state.letThrough.add(id);
  else state.letThrough.delete(id);
  void store.letThrough(id, on);
}

/** In place when the active tab has it drawn, or in a new tab. */
async function showInFeed(entry: Checked) {
  if (state.tab.kind === "x") {
    const shown = await chrome.tabs.sendMessage(state.tab.id, { type: "reveal", id: entry.id } satisfies ToTab).catch(() => false);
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

const goblins = [goblin(2), goblin(4)];
$("home-top").prepend(goblins[0]!);
$("hero").prepend(goblins[1]!);
$("wordmark").append(wordmark(3));

function renderGoblin() {
  const face = state.keyEnd ? (state.settings.enabled ? "idle" : "asleep") : state.typing ? "shy" : "idle";
  for (const g of goblins) g.dataset.face = face;
}

function chomp() {
  for (const g of goblins) {
    if (g.dataset.face !== "idle") continue;
    g.classList.remove("chomping");
    void g.getBoundingClientRect();
    g.classList.add("chomping");
  }
}
for (const g of goblins) g.addEventListener("animationend", () => g.classList.remove("chomping"));

const views = $("views");

function render() {
  const setup = !state.keyEnd;
  const settings = !setup && state.view === "settings";
  $("setup").hidden = !setup;
  views.hidden = setup;
  views.dataset.view = state.view;
  $("home").inert = settings;
  $("settings").inert = !settings;
  renderGoblin();
  if (!setup) {
    renderHome();
    renderSettings();
  }
}

function go(view: "home" | "settings") {
  closeMenu();
  state.view = view;
  render();
  (view === "settings" ? $("back") : $("to-settings")).focus();
}

$("to-settings").onclick = () => go("settings");
$("back").onclick = () => go("home");
$("filtering").onclick = () => saveSettings({ enabled: !state.settings.enabled });

const keyInput = $<HTMLInputElement>("key");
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
  state.typing = !!keyInput.value;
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
  if (!error) {
    keyInput.value = "";
    state.typing = false;
  }
  renderSetup();
};

// Home: the title, one notice at most, the list or what stands in its place, and strictness

let countdown: ReturnType<typeof setInterval> | undefined;

function notice(): { title?: string; text: string; replace?: boolean } | undefined {
  const { status, settings, tab } = state;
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
  const paused = (state.status.pausedUntil ?? 0) > Date.now();
  if (paused && !countdown) countdown = setInterval(renderNotice, 1000);
  if (!paused && countdown) countdown = void clearInterval(countdown);
}

function place(all: Row[]): { text: string; button?: string; act?: () => void } | undefined {
  const { tab } = state;
  if (tab.kind === "stale") return { text: "Reload to start. This tab was open before Slop Goblin was.", button: "Reload tab", act: () => chrome.tabs.reload(tab.id) };
  if (tab.kind === "other" && !state.checked.length)
    return { text: "Not on X. Open X and the goblin starts checking posts.", button: "Open x.com", act: () => chrome.tabs.create({ url: "https://x.com/home" }) };
  if (!all.length && !state.undo) return { text: "Nothing hidden yet. Posts get checked as you scroll." };
}

let placeAct: (() => unknown) | undefined;
$("place-button").onclick = () => placeAct?.();

function renderHome() {
  renderNotice();
  const { enabled, strictness } = state.settings;
  $("filtering").setAttribute("aria-checked", String(enabled));
  $("off").hidden = enabled;
  $("on").hidden = !enabled;
  const all = enabled ? rows() : undefined;
  const p = all && place(all);
  renderList(p ? [] : all);
  if (!all) return;
  const levels = $("levels");
  levels.style.setProperty("--level", String(STRICTNESS.indexOf(strictness)));
  for (const b of levels.querySelectorAll<HTMLButtonElement>("button")) b.setAttribute("aria-pressed", String(b.dataset.level === strictness));
  setText($("level-line"), LEVELS[strictness]);
  $("place").hidden = !p;
  $("scroller").hidden = !!p;
  setText($("place-text"), p?.text ?? "");
  $("place-button").hidden = !p?.button;
  setText($("place-button"), p?.button ?? "");
  placeAct = p?.act;
  renderUndo();
}

$("levels").onclick = (e) => {
  const level = (e.target as Element).closest<HTMLButtonElement>("button")?.dataset.level as Strictness | undefined;
  if (level && level !== state.settings.strictness) saveSettings({ strictness: level });
};
$("notice-replace").onclick = $("replace").onclick = () => void store.removeKey();
wire({ show: (row) => void showInFeed(row.entry), release });

// Letting a post through or always showing its author takes it off the list, with one Undo bar
// for 5 s, held while pointed at or focused.

function release(row: Row, why: Undo["why"]) {
  const { entry } = row;
  if (why === "post") letThrough(entry.id, true);
  else trust(entry.handle, true);
  state.undo = { entry, why, name: displayName(entry), stored: false };
  armUndo();
  renderHome();
  $("undo-button").focus();
}

function armUndo() {
  const undo = state.undo;
  if (!undo) return;
  clearTimeout(undo.timer);
  undo.timer = setTimeout(() => {
    if (state.undo !== undo) return;
    state.undo = undefined;
    renderHome();
  }, UNDO_MS);
}

function renderUndo() {
  const { undo } = state;
  $("undo").hidden = !undo;
  if (undo) setText($("undo-text"), undo.why === "post" ? "This post won’t be hidden again" : `Posts from ${undo.name} will always show`);
}

/** After storage changes: an Undo whose let-through or always-show went away was undone elsewhere. */
function checkUndo() {
  const { undo } = state;
  if (!undo) return;
  const held = undo.why === "post" ? state.letThrough.has(undo.entry.id) : state.settings.trusted.includes(undo.entry.handle.toLowerCase());
  if (held) undo.stored = true;
  else if (undo.stored) state.undo = undefined;
}

const undoBar = $("undo");
const hold = () => clearTimeout(state.undo?.timer);
// Checked a tick later, when focus has landed: the window losing focus isn't the reader leaving.
const letGo = () => setTimeout(() => !undoBar.contains(document.activeElement) && !undoBar.matches(":hover") && armUndo());
undoBar.onpointerenter = hold;
undoBar.onpointerleave = letGo;
undoBar.addEventListener("focusin", hold);
undoBar.addEventListener("focusout", letGo);

$("undo-button").onclick = () => {
  const undo = state.undo!;
  state.undo = undefined;
  if (undo.why === "post") letThrough(undo.entry.id, false);
  else trust(undo.entry.handle, false);
  renderHome();
  focusRow(undo.entry.id);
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
  toggle.onclick = () => saveSettings({ groups: { ...state.settings.groups, [g]: !state.settings.groups[g] } });
  li.append(el("i", "sq"), words, toggle);
  $("groups").append(li);
  groupSwitches.set(g, toggle);
}

function renderSettings() {
  const { groups, trusted } = state.settings;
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
  setText($("key-end"), state.keyEnd ?? "");
  const { posts, tokens } = state.usage;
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
  render();
  const chips = $("chips").querySelectorAll<HTMLElement>(".chip");
  (chips[i] ?? chips[i - 1] ?? $("trusted-title")).focus();
};

// Live updates from storage, the worker and the active tab

/** X's light theme draws the popup light; dim and dark draw it dark. Until X is seen, the system's. */
function setTheme(theme: Theme | undefined) {
  document.documentElement.dataset.theme = theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}

chrome.storage.onChanged.addListener((changes, area) => {
  const v = (k: string) => changes[k]?.newValue;
  if (area === "sync" && changes.settings) state.settings = store.readSettings(v("settings"));
  if (area === "local") {
    if (changes.apiKey) {
      state.keyEnd = lastFour(v("apiKey"));
      state.view = "home";
      if (!state.keyEnd) queueMicrotask(() => keyInput.focus());
    }
    if (changes.letThrough) state.letThrough = new Set(Object.keys(store.readLetThrough(v("letThrough"), undefined)));
    if (changes.usage) state.usage = store.readUsage(v("usage"));
    if (changes.siteTheme) setTheme(v("siteTheme") as Theme | undefined);
  }
  if (area === "session") {
    if (changes.status) state.status = (v("status") as Status | undefined) ?? {};
    if (changes.checked) {
      const before = new Set(state.checked.map((e) => e.id));
      state.checked = (v("checked") as Checked[] | undefined) ?? [];
      // A post newly hidden while the popup is open.
      if (rows().some((r) => !before.has(r.entry.id))) {
        chomp();
        void chrome.storage.session.set({ seenAt: Date.now() });
      }
    }
  }
  checkUndo();
  render();
});

chrome.runtime.onMessage.addListener((msg: ToPopup, sender) => {
  if (msg.type !== "unreadable" || state.tab.kind !== "x" || sender.tab?.id !== state.tab.id) return;
  state.tab.unreadable = msg.value;
  renderNotice();
});

chrome.tabs.onUpdated.addListener(async (id, change) => {
  if (!change.status || !("id" in state.tab) || id !== state.tab.id) return;
  state.tab = await activeTab();
  renderHome();
});

// The first frame, drawn from storage

const [{ settings }, local, session, key, tab] = await Promise.all([
  chrome.storage.sync.get("settings"),
  chrome.storage.local.get(["letThrough", "notSlop", "usage", "siteTheme"]),
  chrome.storage.session.get(["status", "checked", "seenAt"]),
  store.getKey(),
  activeTab(),
]);
setTheme(local.siteTheme as Theme | undefined);
state.settings = store.readSettings(settings);
state.letThrough = new Set(Object.keys(store.readLetThrough(local.letThrough, local.notSlop)));
state.usage = store.readUsage(local.usage);
state.status = (session.status as Status | undefined) ?? {};
state.checked = (session.checked as Checked[] | undefined) ?? [];
state.keyEnd = lastFour(key);
state.tab = tab;
render();
renderSetup();

// It chomps once on opening if something was hidden since it last opened.
const seenAt = typeof session.seenAt === "number" ? session.seenAt : 0;
if (rows().some((r) => r.entry.at > seenAt)) chomp();
void chrome.storage.session.set({ seenAt: Date.now() });
