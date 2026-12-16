// Hands each entry to `mise run record` on this Mac. The badge counts posts saved, or shows "off".

chrome.runtime.onMessage.addListener((entry) => {
  fetch("http://127.0.0.1:8737/", { method: "POST", body: JSON.stringify(entry) })
    .then((res) => res.text())
    .then((n) => chrome.action.setBadgeText({ text: n }))
    .catch(() => chrome.action.setBadgeText({ text: "off" }));
});
