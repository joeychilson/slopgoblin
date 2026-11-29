import type { ClassifyResponse, RuntimeMessage, TabMessage } from "../core/messages.ts";
import { notSlopWith } from "../core/settings.ts";
import { store } from "../core/storage.ts";
import { startBadge } from "./badge.ts";
import { prune } from "./cache.ts";
import { recordChecked } from "./checked.ts";
import { classify, prioritize, restoreApiKey, setApiKey } from "./classifier.ts";

void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
startBadge();

let keyWatched = false;
const keyLoaded = Promise.all([store.apiKey.get(), store.status.get()]).then(([key, status]) => {
  if (!keyWatched) restoreApiKey(key, status);
});
store.apiKey.watch((key) => {
  keyWatched = true;
  setApiKey(key);
  if (key) void tellTabs({ type: "retry" });
});
void prune();

/** Where the content scripts run, from the manifest. */
const SITE_URLS = [
  ...new Set(chrome.runtime.getManifest().content_scripts?.flatMap((s) => s.matches ?? [])),
];

chrome.runtime.onMessage.addListener((message: RuntimeMessage, _, sendResponse) => {
  switch (message.type) {
    case "classify":
      keyLoaded
        .then(() => classify(message.post, message.cachedOnly, message.priority))
        .then(sendResponse, (error: unknown) => {
          console.error("Slop Goblin:", error);
          sendResponse({ unavailable: true } satisfies ClassifyResponse);
        });
      return true;
    case "prioritize":
      prioritize(message.ids);
      return false;
    case "checked":
      void recordChecked(message.posts);
      return false;
    case "not-slop":
      // Saved here alone: `update` queues changes only within one page, so two pages saving at
      // once could each drop the other's let-through.
      void store.notSlop.update((saved) => notSlopWith(saved, message.id, message.notSlop));
      return false;
    case "tab-state":
      // For the side panel.
      return false;
  }
});

async function tellTabs(message: TabMessage) {
  const tabs = await chrome.tabs.query({ url: SITE_URLS });
  const ids = tabs.flatMap(({ id }) => (id === undefined ? [] : [id]));
  // Tabs opened before the extension was installed have no content script to answer.
  await Promise.all(ids.map((id) => chrome.tabs.sendMessage(id, message).catch(() => {})));
}
