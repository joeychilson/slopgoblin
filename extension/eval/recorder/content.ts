// Forwards what the extension's own page.ts copies (so never a direct message or chat), and which
// posts came on screen, to the recorder's worker.

import { CELL, EVENT, onEmbedded, readCell } from "../../src/x";

const forward = (entry: object) =>
  void chrome.runtime.sendMessage({ ...entry, at: Date.now(), page: location.pathname + location.search }).catch(() => {});

// With Slop Goblin installed too, two page scripts each copy every response.
const recent: string[] = [];
document.addEventListener(EVENT, (e) => {
  const detail = (e as CustomEvent).detail;
  if (typeof detail !== "string" || recent.includes(detail)) return;
  recent.push(detail);
  if (recent.length > 20) recent.shift();
  const cut = detail.indexOf("\n");
  forward({ type: "response", url: detail.slice(0, cut), body: detail.slice(cut + 1) });
});

onEmbedded((body) => forward({ type: "response", url: "embedded", body }));

const noted = new Set<string>();
const visible = new IntersectionObserver(
  (entries) => {
    for (const { isIntersecting, target } of entries) {
      const id = isIntersecting ? readCell(target)?.id : undefined;
      if (!id || noted.has(location.pathname + id)) continue;
      noted.add(location.pathname + id);
      forward({ type: "seen", id });
    }
  },
  { threshold: 0.5 },
);
const watched = new WeakSet<Element>();
new MutationObserver(() => {
  for (const cell of document.querySelectorAll(CELL)) {
    if (watched.has(cell)) continue;
    watched.add(cell);
    visible.observe(cell);
  }
}).observe(document.documentElement, { childList: true, subtree: true });
