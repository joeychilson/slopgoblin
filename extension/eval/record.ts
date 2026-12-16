// Records the posts x.com loads while you browse it, into eval/data/ (gitignored). Builds the
// recorder extension into build/recorder/, to load unpacked once in chrome://extensions, then
// appends what it sends. Responses without a post in them are dropped, not saved.

import { appendFileSync, cpSync, mkdirSync } from "node:fs";
import { readPosts } from "../src/x";

const root = `${import.meta.dir}/..`;
const out = `${root}/build/recorder`;
mkdirSync(out, { recursive: true });
cpSync(`${import.meta.dir}/recorder/manifest.json`, `${out}/manifest.json`);
const BUILD = String(Date.now());
for (const entry of [`${root}/src/page.ts`, `${import.meta.dir}/recorder/content.ts`, `${import.meta.dir}/recorder/background.ts`]) {
  await Bun.build({ entrypoints: [entry], target: "browser", format: "iife", outdir: out, define: { BUILD: JSON.stringify(BUILD) } });
}

const file = `${import.meta.dir}/data/x-recording-${new Date().toISOString().slice(0, 16).replace(":", "")}.jsonl`;
const ids = new Set<string>();
Bun.serve({
  hostname: "127.0.0.1",
  port: 8737,
  async fetch(req) {
    // Only the recorder: a web page could post here too.
    if (req.method !== "POST" || !req.headers.get("origin")?.startsWith("chrome-extension://")) return new Response("", { status: 403 });
    const entry = await req.json();
    if (entry.type === "response") {
      const posts = readPosts(entry.body);
      if (posts.length) appendFileSync(file, `${JSON.stringify(entry)}\n`);
      for (const p of posts) ids.add(p.id);
      if (posts.length) console.log(`${ids.size} posts  +${posts.length}  ${entry.page}`);
    } else if (entry.type === "seen") appendFileSync(file, `${JSON.stringify(entry)}\n`);
    return new Response(String(ids.size), { headers: { "x-build": BUILD } });
  },
});
console.log(`Recorder built in ${out}\nSaving to ${file}`);
