// The API key leaves the browser only as the x-goog-api-key header to Google. This drives the
// worker's whole request path, through every answer Google gives, then looks everywhere the key
// could have leaked: requests, storage, the answer cache, messages to tabs, replies and logs.

import "fake-indexeddb/auto";
import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { buildPageScripts } from "../build";
import { buildInput, ENDPOINT, type Input } from "../src/filter";
import { readPosts } from "../src/x";
import { fakeChrome, install } from "./chrome";

const KEY = "AIzaFAKE_first_key_0123456789abcdef";
const NEW_KEY = "AIzaFAKE_second_key_9876543210fedcba";
const keys = [KEY, NEW_KEY];
const leaks = (v: unknown) => keys.some((k) => (typeof v === "string" ? v : (JSON.stringify(v) ?? "")).includes(k));

const fake = fakeChrome({ local: { apiKey: KEY } });
const requests: { url: string; headers: Record<string, string>; body: string }[] = [];
const replies: Response[] = [];
let unexpected = 0;
const answered: unknown[] = [];
const logs: string[] = [];
const realFetch = globalThis.fetch;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const judged = (p: number) =>
  json(200, {
    answers: { kind: { probabilities: { ragebait: p, fine: 1 - p } }, rubric: { score: p * 3 } },
    usage: { total_input_tokens: 1900 },
  });
const badKey = () => json(400, { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } });

const posts = readPosts(await Bun.file(`${import.meta.dir}/fixtures/home.json`).text());
const inputs = new Map(posts.map((p) => [p.id, buildInput(p)]));
const input = (id: string): Input => inputs.get(id)!;

async function send(msg: unknown) {
  const reply = await fake.toWorker(msg);
  answered.push(reply);
  return reply;
}
const ask = (id: string) => send({ type: "ask", id, input: input(id), context: 0 });

beforeAll(async () => {
  install(fake);
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), headers: Object.fromEntries(new Headers(init?.headers)), body: String(init?.body) });
    const next = replies.shift();
    if (next) return next;
    unexpected++;
    return judged(0);
  }) as typeof fetch;
  for (const level of ["log", "info", "warn", "error", "debug", "trace"] as const) {
    spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(Bun.inspect(args)));
  }
  await import("../src/background");
});

afterAll(() => {
  globalThis.fetch = realFetch;
});

test("every answer Google gives, and a new key, keep the key in the header", async () => {
  expect(await send({ type: "hello" })).toEqual({ letThrough: [] });

  replies.push(judged(0.9));
  expect(await ask("2001")).toEqual({ odds: { ragebait: 0.9, fine: expect.closeTo(0.1), score: expect.closeTo(0.9) } });
  expect(await send({ type: "lookup", posts: [{ id: "2001", context: 0 }] })).toHaveProperty("2001");

  // An image Google can't fetch (400 or 404): asked again without images or image footer.
  replies.push(json(404, { error: { code: 404, message: "Cannot fetch content from the provided URL." } }), judged(0.2));
  expect(await ask("2003")).toHaveProperty("odds");
  const retriedBody = JSON.parse(requests.at(-1)!.body);
  expect(retriedBody.input).toHaveLength(1);
  expect(retriedBody.input[0].text).not.toContain("image follows");

  // Rate limited: nothing is sent until the pause is over, then one request probes before the rest follow.
  replies.push(json(429, { error: { code: 429, message: "Quota exceeded.", details: [{ retryDelay: "0.05s" }] } }));
  expect(await ask("2004")).toEqual({ wait: 50 });
  expect((await ask("2004")).wait).toBeWithin(1, 51);
  await Bun.sleep(60);
  replies.push(judged(0.1));
  expect(await Promise.all([ask("2004"), ask("2006")])).toEqual([expect.objectContaining({ odds: expect.anything() }), { wait: 250 }]);

  // An error that won't go away by retrying, then a refusal.
  replies.push(json(400, { error: { code: 400, message: "Request contains an invalid argument." } }));
  expect(await ask("2006")).toEqual({ gaveUp: true });
  replies.push(json(200, { prompt_feedback: { block_reason: "PROHIBITED_CONTENT" }, usage: { total_input_tokens: 0 } }));
  expect(await ask("2007")).toEqual({ odds: { nsfw: 1 } });

  // A rejected key counts only when a request sent later is rejected too.
  replies.push(badKey());
  expect(await ask("2008")).toEqual({ gaveUp: true });
  await Bun.sleep(5);
  replies.push(badKey());
  expect(await ask("2009")).toEqual({ wait: 86_400_000 });
  await Bun.sleep(5);
  expect(fake.data.session.status).toEqual({ badKey: "API key not valid. Please pass a valid API key." });
  const sent = requests.length;
  expect(await ask("2010")).toEqual({ wait: 86_400_000 });
  expect(requests).toHaveLength(sent);

  // The popup saves a new key: tabs retry, and requests use it.
  await chrome.storage.local.set({ apiKey: NEW_KEY });
  await Bun.sleep(20);
  expect(fake.sentToTabs).toContainEqual({ tab: 1, msg: { type: "retry" } });
  replies.push(judged(0.3));
  expect(await ask("2010")).toHaveProperty("odds");
  expect(requests.at(-1)!.headers["x-goog-api-key"]).toBe(NEW_KEY);

  // Filtering turned off while a request is failing: it isn't tried again, and nothing else is sent.
  replies.push(json(503, {}));
  const failing = ask("2005");
  await Bun.sleep(50);
  await chrome.storage.sync.set({ settings: { enabled: false } });
  expect(await failing).toEqual({ wait: 250 });
  const beforeOff = requests.length;
  expect(await ask("2005")).toEqual({ wait: 250 });
  expect(requests).toHaveLength(beforeOff);
  await chrome.storage.sync.set({ settings: { enabled: true } });

  // Two tabs asking for the same post concurrently share one request to Google.
  replies.push(judged(0.4));
  const beforeDedup = requests.length;
  const [dupA, dupB] = await Promise.all([
    fake.toWorker({ type: "ask", id: "2002", input: input("2002"), context: 0 }, 1),
    fake.toWorker({ type: "ask", id: "2002", input: input("2002"), context: 0 }, 2),
  ]);
  expect(dupA).toHaveProperty("odds");
  expect(dupB).toEqual(dupA);
  expect(requests).toHaveLength(beforeDedup + 1);

  // The rest of what tabs send the worker.
  await send({ type: "checked", entries: [{ id: "2001", handle: "metrodesk", name: "Metro Desk", text: "BREAKING", odds: { ragebait: 0.9 }, at: 1 }] });
  await send({ type: "let", id: "2001", on: true });
  await send({ type: "theme", theme: "dark" });
  await send({ type: "follow", handle: "metrodesk", following: true });
  // Usage and the checked list are written on timers.
  await Bun.sleep(1_100);

  expect(unexpected).toBe(0);
  expect(requests).toHaveLength(12);
});

test("the key goes only in the x-goog-api-key header, only to Google", () => {
  for (const r of requests) {
    expect(r.url).toBe(ENDPOINT);
    expect(new URL(r.url).host).toBe("generativelanguage.googleapis.com");
    expect(leaks(r.url) || leaks(r.body)).toBe(false);
    const { "x-goog-api-key": key, ...rest } = r.headers;
    expect(keys).toContain(key!);
    expect(leaks(rest)).toBe(false);
  }
});

test("the key is never stored anywhere but local.apiKey", async () => {
  const written = fake.writes.filter((w) => leaks(w.value));
  expect(written).toEqual([{ area: "local", op: "set", value: { apiKey: NEW_KEY } }]);
  expect(leaks(fake.data.sync) || leaks(fake.data.session)).toBe(false);
  const { apiKey, ...rest } = fake.data.local;
  expect(apiKey).toBe(NEW_KEY);
  expect(leaks(rest)).toBe(false);
  expect(fake.accessLevels.local).toBe("TRUSTED_CONTEXTS");

  const dbs = await indexedDB.databases();
  expect(dbs.map((d) => d.name)).toEqual(["answers"]);
  const db = await new Promise<IDBDatabase>((resolve) => {
    const open = indexedDB.open("answers");
    open.onsuccess = () => resolve(open.result);
  });
  const all = await new Promise<unknown[]>((resolve) => {
    const r = db.transaction("answers").objectStore("answers").getAll();
    r.onsuccess = () => resolve(r.result);
  });
  expect(all.length).toBeGreaterThan(0);
  expect(leaks(all)).toBe(false);
  db.close();
});

test("the key is never in a message to a tab, a reply, or a log", () => {
  expect(fake.sentToTabs.length).toBeGreaterThan(0);
  expect(leaks(fake.sentToTabs)).toBe(false);
  expect(leaks(answered)).toBe(false);
  expect(logs.some(leaks)).toBe(false);
});

test("the scripts in X's pages don't contain the key's storage name", async () => {
  const builds = await buildPageScripts();
  const files = builds.flatMap((b) => b.outputs);
  expect(files).toHaveLength(2);
  for (const f of files) expect(await f.text()).not.toContain("apiKey");
});
