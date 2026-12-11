// Runs in X's own page world, before X's scripts: hands the content script a copy of each
// GraphQL response, and of follows and unfollows. X must see no difference. The original
// response and promise go back untouched, copies come from a clone, nothing here throws into
// X's code, and no request waits on us.

import { EVENT, wanted } from "./x";

const copy = (url: string, body: string) => document.dispatchEvent(new CustomEvent(EVENT, { detail: `${url}\n${body}` }));
const absolute = (url: unknown) => new URL(String(url), location.href).href;
const ignore = () => {};

const fetch = window.fetch;
window.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
  const promise = fetch.apply(this, args);
  try {
    const [input] = args;
    const url = absolute(input instanceof Request ? input.url : input);
    if (wanted(url)) {
      promise.then((res) => {
        try {
          if (res.ok) res.clone().text().then((body) => copy(url, body), ignore);
        } catch {}
      }, ignore);
    }
  } catch {}
  return promise;
} as typeof fetch;

const urls = new WeakMap<XMLHttpRequest, string>();
const { open, send } = XMLHttpRequest.prototype;

XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: unknown[]) {
  try {
    urls.set(this, absolute(args[1]));
  } catch {}
  return (open as (...a: unknown[]) => void).apply(this, args);
};

XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
  try {
    const url = urls.get(this);
    if (url && wanted(url)) this.addEventListener("load", copyXhr);
  } catch {}
  return send.call(this, body);
};

function copyXhr(this: XMLHttpRequest) {
  try {
    const url = urls.get(this);
    if (!url || this.status < 200 || this.status >= 300) return;
    const type = this.responseType;
    const body = type === "" || type === "text" ? this.responseText : type === "json" ? JSON.stringify(this.response) : "";
    if (body) copy(url, body);
  } catch {}
}
