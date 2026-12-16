// Passes what the content script saw to `mise run record`, and shows its count on the toolbar.
// When record has built a newer recorder than this one, it loads that.

declare const BUILD: string;

chrome.runtime.onMessage.addListener((entry) => {
  fetch("http://127.0.0.1:8737/", { method: "POST", body: JSON.stringify(entry) })
    .then(async (res) => {
      chrome.action.setBadgeText({ text: await res.text() });
      const build = res.headers.get("x-build");
      if (build && build !== BUILD) chrome.runtime.reload();
    })
    .catch(() => chrome.action.setBadgeText({ text: "off" }));
});
