// Your own verdicts, blind: each post as X shows it, with no label or score from anyone else.
// Saves as you go, and picks up where you left off.
//
//   mise run review           the newest round: the ids in eval/data/review-<n>.txt, one a line,
//                             answered into labels/reader-<n>.jsonl
//   /sheet?ids=1,2,3          the same cards without the buttons, for whoever labels first

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { GROUPS, type Account, type Post } from "../src/filter";
import { DATA, jsonl, readerRound, recorded, videos, type Label } from "./data";

let round = 1;
while (existsSync(`${DATA}review-${round + 1}.txt`)) round++;
const ANSWERS = readerRound(round);
const posts = recorded();
const mp4 = videos();
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const n = (v?: number) => (v === undefined ? "?" : Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v));
const months = (from?: string, to?: string) => (from && to ? Math.round((Date.parse(to) - Date.parse(from)) / 2.63e9) : undefined);

function who(a: Account, at: string) {
  const age = months(a.createdAt, at);
  const facts = [`${n(a.followers)} followers`, `follows ${n(a.following)}`, `${n(a.posts)} posts`];
  if (age !== undefined) facts.push(age < 24 ? `joined ${age} mo before this` : `joined ${a.createdAt!.slice(0, 4)}`);
  if (a.badge?.text) facts.push(a.badge.text);
  if (a.selfLabel) facts.push(`${a.selfLabel} account`);
  return `<div class="who">${a.avatar ? `<img class="av" src="${esc(a.avatar)}">` : ""}<div><b>${esc(a.name)}</b>${a.blue ? " <i>✓</i>" : ""}${a.verifiedType ? ` <i>${esc(a.verifiedType)}</i>` : ""} <span>@${esc(a.handle)}</span>
    <small>${esc(facts.join(" · "))}</small>${a.bio ? `<small>Bio: ${esc(a.bio)}${a.website ? ` · ${esc(a.website)}` : ""}</small>` : ""}</div></div>`;
}

function body(p: Post, frames?: Set<string>): string {
  const media = p.media.map((m) => {
    if (m.kind === "photo") return `<img src="${esc(m.image)}?name=small">`;
    const tag = `${m.kind === "gif" ? "GIF" : `video ${m.seconds ?? "?"}s`}${m.creditedTo ? ` from @${esc(m.creditedTo)}` : ""}`;
    const id = new URL(m.image).pathname.replace(/\W/g, "_");
    const view = frames
      ? (frames.has(id) ? [1, 2, 3].map((i) => `<img src="/frames/${id}-${i}.jpg">`).join("") : `<img src="${esc(m.image)}?name=small">`)
      : `<video controls preload="metadata" poster="${esc(m.image)}" src="${esc(mp4.get(m.image))}"></video>`;
    return `<figure>${view}<figcaption>${tag}</figcaption></figure>`;
  });
  const c = p.card;
  return `<p>${esc(p.text)}</p>${media.length ? `<div class="media n${Math.min(media.length, 2)}">${media.join("")}</div>` : ""}
    ${p.article ? `<div class="box"><b>Article: ${esc(p.article.title)}</b><p>${esc(p.article.preview)}</p></div>` : ""}
    ${c ? `<div class="box">${c.poll ? `Poll: ${c.poll.map(esc).join(" · ")}` : `<b>${esc(c.title)}</b> ${esc(c.description?.slice(0, 200))} <small>${esc(c.domain)}</small>`}</div>` : ""}
    ${p.note ? `<div class="box note"><b>Readers added context</b><p>${esc(p.note.text)}</p></div>` : ""}`;
}

/** What X itself prints on the post. */
function flags(p: Post) {
  const said = [p.promoted && "Ad", p.paidPromotion && "Paid partnership", p.aiMedia && "Made with AI"].filter(Boolean);
  return said.length ? `<div class="box note"><b>X's own label:</b> ${said.join(" · ")}</div>` : "";
}

function card(p: Post, frames?: Set<string>) {
  const { views, likes, replies, reposts, quotes } = p.counts;
  const parent = p.replyTo?.post;
  return `<article>
    ${parent ? `<div class="parent"><small>Replying to</small>${who(parent.author, parent.createdAt)}${body(parent, frames)}</div>` : p.replyTo ? `<small>Replying to @${esc(p.replyTo.handle)}</small>` : ""}
    ${who(p.author, p.createdAt)}${body(p, frames)}
    ${p.quote ? `<div class="box">${who(p.quote.author, p.quote.createdAt)}${body(p.quote, frames)}</div>` : ""}
    <small>${esc(p.createdAt.slice(0, 10))} · ${n(views)} views · ${n(likes)} likes · ${n(replies)} replies · ${n(reposts)} reposts · ${n(quotes)} quotes${p.sensitive ? " · marked sensitive" : ""}</small>
    ${flags(p)}
  </article>`;
}

const CSS = `*{box-sizing:border-box;margin:0}body{font:15px/1.4 system-ui,sans-serif;background:#fff;color:#0f1419}
article{width:560px;padding:14px;border:1px solid #cfd9de;border-radius:12px;background:#fff}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0}
.who{display:flex;gap:8px}.av{width:36px;height:36px;border-radius:50%}small{display:block;color:#536471;font-size:12px}span{color:#536471}i{color:#1d9bf0;font-style:normal}
.media{display:grid;gap:4px;margin:8px 0}.media.n2{grid-template-columns:1fr 1fr}.media img,.media video{width:100%;max-height:420px;object-fit:contain;background:#eee;border-radius:8px}
figure{margin:0}figcaption{font-size:12px;color:#536471}.box{border:1px solid #cfd9de;border-radius:10px;padding:10px;margin:8px 0}.note{background:#f7f9f9}
.parent{border-left:3px solid #cfd9de;padding-left:10px;margin-bottom:12px;max-height:340px;overflow:hidden}`;

const SHEET_CSS = `body{width:1180px;padding:10px}main{columns:2;column-gap:12px}section{break-inside:avoid;margin-bottom:12px}h3{font:700 15px ui-monospace,monospace}
article{padding:10px}.media img{max-height:230px}figure{display:grid;grid-template-columns:repeat(3,1fr);gap:2px}figure img{max-height:130px!important}figcaption{grid-column:1/-1}figure img:only-of-type{grid-column:1/-1}
p{font-size:13px;display:-webkit-box;-webkit-line-clamp:22;-webkit-box-orient:vertical;overflow:hidden}`;

/** Post ids with three frames already cut from each video, in eval/data/frames/. */
const FRAMES = `${DATA}frames/`;
const hasFrames = { has: (id: string) => existsSync(`${FRAMES}${id}-3.jpg`) } as Set<string>;

const queue = () => readFileSync(`${DATA}review-${round}.txt`, "utf8").split("\n").map((l) => l.trim()).filter((id) => posts.has(id));
const done = () => new Map(jsonl<Label>(ANSWERS).map((l) => [l.id, l]));

const kinds = Object.values(GROUPS).flatMap((g) => Object.entries(g.kinds).map(([id, label]) => ({ id, label, group: g.name })));

function review(url: URL) {
  const ids = queue();
  const have = done();
  const at = url.searchParams.get("id") ?? ids.find((id) => !have.has(id));
  if (!at) return `<style>${CSS}body{padding:40px}</style><h2>All ${ids.length} done. Thank you!</h2>`;
  const i = ids.indexOf(at);
  const mine = have.get(at);
  const groups = [...new Set(kinds.map((k) => k.group))];
  return `<!doctype html><meta charset="utf-8"><title>${i + 1} of ${ids.length}</title><style>${CSS}
    body{background:#f7f9f9;display:flex;align-items:flex-start;gap:24px;justify-content:center;padding:24px}aside{width:330px;position:sticky;top:24px;align-self:start}
    button{font:inherit;padding:8px 12px;border:1px solid #cfd9de;border-radius:8px;background:#fff;cursor:pointer}button.on{background:#0f1419;color:#fff}
    #v button{width:100%;text-align:left;margin-bottom:6px;font-weight:600}#v small{display:inline;font-weight:400;margin-left:6px}#k{display:none;margin-top:12px}#k.on{display:block}#k button{padding:4px 9px;margin:0 4px 5px 0;font-size:13px}h4{font-size:12px;color:#536471;margin-top:6px}progress{width:100%}</style>
    ${card(posts.get(at)!.post)}
    <aside><progress value="${have.size}" max="${ids.length}"></progress><small>${i + 1} of ${ids.length}${i > 0 ? ` · <a href="/?id=${ids[i - 1]}">back</a>` : ""} · <a href="https://x.com/i/status/${at}" target="_blank">open on X</a></small>
    <h3 style="margin:10px 0">Is this junk?</h3>
    <div id="v"><button data-v="junk">J · Junk <small>hide it, whatever the topic</small></button><button data-v="borderline">B · Borderline <small>a bit junky, could go either way</small></button><button data-v="notForMe">N · Not for me <small>I'd scroll past, but it isn't junk</small></button><button data-v="fine">F · Fine <small>leave it</small></button><button data-v="unsure">U · Can't tell</button></div>
    <div id="k"><h3>What kind? <small style="display:inline">optional, main one first</small></h3>${groups.map((g) => `<h4>${g}</h4>${kinds.filter((k) => k.group === g).map((k) => `<button data-k="${k.id}">${k.label}</button>`).join("")}`).join("")}<h4>None of these</h4><button data-k="other">Other junk</button><p><button id="go">⏎ · Next</button></p></div></aside>
    <script>
      let verdict = ${JSON.stringify(mine?.notForMe ? "notForMe" : (mine?.verdict ?? null))}, cats = ${JSON.stringify(mine?.cats ?? [])};
      const draw = () => { for (const b of document.querySelectorAll("[data-v]")) b.classList.toggle("on", b.dataset.v === verdict);
        for (const b of document.querySelectorAll("[data-k]")) b.classList.toggle("on", cats.includes(b.dataset.k));
        document.getElementById("k").classList.toggle("on", verdict === "junk" || verdict === "borderline"); };
      const save = async () => { if (!verdict) return; await fetch("/", { method: "POST", body: JSON.stringify({ id: "${at}", verdict: verdict === "notForMe" ? "fine" : verdict, notForMe: verdict === "notForMe" || undefined, cats: verdict === "junk" || verdict === "borderline" ? cats : [] }) }); location.href = "/"; };
      const pick = (v) => { verdict = v; draw(); if (v !== "junk" && v !== "borderline") save(); };
      document.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.id === "go") save(); else if (b.dataset.v) pick(b.dataset.v); else { const k = b.dataset.k; cats = cats.includes(k) ? cats.filter((c) => c !== k) : [...cats, k]; draw(); } });
      document.addEventListener("keydown", (e) => { if (e.metaKey || e.ctrlKey) return; const v = { j: "junk", b: "borderline", n: "notForMe", f: "fine", u: "unsure" }[e.key]; if (v) pick(v); else if (e.key === "Enter") { e.preventDefault(); save(); } });
      draw();
    </script>`;
}

const html = (s: string) => new Response(s, { headers: { "content-type": "text/html; charset=utf-8" } });
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.PORT ?? 4319),
  async fetch(req) {
    const url = new URL(req.url);
    if (req.method === "POST") {
      const { id, verdict, cats, notForMe } = await req.json();
      appendFileSync(ANSWERS, `${JSON.stringify({ id, verdict, cats, notForMe, by: "human" } satisfies Label)}\n`);
      return new Response("saved");
    }
    const frame = /^\/frames\/(\w+-\d\.jpg)$/.exec(url.pathname)?.[1];
    if (frame) return new Response(Bun.file(FRAMES + frame));
    if (url.pathname === "/sheet") {
      const ids = (url.searchParams.get("ids") ?? "").split(",").filter((id) => posts.has(id));
      return html(`<!doctype html><meta charset="utf-8"><style>${CSS}${SHEET_CSS}</style><main>${ids.map((id) => `<section><h3>${id}</h3>${card(posts.get(id)!.post, hasFrames)}</section>`).join("")}</main>`);
    }
    return html(review(url));
  },
});
console.log(`Review round ${round}: ${server.url}  (${done().size} of ${queue().length} done)`);
