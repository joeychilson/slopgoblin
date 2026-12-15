// The filter's measure and its parity proof. Recorded X responses go through the extension's own
// reader, input builder, sure things and score, and are scored against hand-checked labels
// (LABELING.md). Answers are cached by a hash of the exact request, so an unchanged filter sends
// nothing. Real posts stay in eval/data/, which git ignores.
//
//   mise run eval             tables, asking Google only about requests not yet cached
//   mise run eval --dry       count what would be asked, and ask nothing
//   mise run eval --misses    also list missed junk and real posts hidden at Balanced
//   mise run eval --groups    also list per-group recall and false-positive attribution
//   mise run eval --suite     also run the mined real hard cases and synthetic adversarial suite

import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { buildInput, CUTS, decide, DOLLARS_PER_TOKEN, GROUP_IDS, junk, KINDS, MODEL, QUESTIONS, settled, textOnlyInput, type Input, type Kind, type Odds, type Post } from "../src/filter";
import { mergePost, readPosts } from "../src/x";
import { SYNTHETIC_CASES } from "./synthetic";

const DATA = `${import.meta.dir}/data/`;
const ODDS = `${DATA}odds.jsonl`;
const argv = Bun.argv.slice(2);
const args = new Set(argv);
const flag = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const model = flag("--model") ?? MODEL;
const lines = (path: string) => readFileSync(path, "utf8").split("\n").filter((l) => l.trim());
const hash = (v: unknown) => new Bun.CryptoHasher("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 24);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Posts, one copy per id, merged with the extension's own mergePost.
const posts = new Map<string, Post>();
const seenIn: Set<string>[] = [];
for (const file of readdirSync(DATA).filter((f) => /^x-recording-.*\.jsonl$/.test(f)).sort()) {
  const ids = new Set<string>();
  for (const line of lines(DATA + file)) {
    const entry = JSON.parse(line);
    if (entry.type !== "response") continue;
    for (const p of readPosts(entry.body)) {
      ids.add(p.id);
      const kept = posts.get(p.id);
      posts.set(p.id, kept ? mergePost(kept, p) : p);
    }
  }
  seenIn.push(ids);
}

// Labels: a human's always wins; otherwise the file that sorts last.
// `mined.jsonl` is kept separate from the unbiased feed sample so CUTS stay prevalence-calibrated.
interface Label {
  id: string;
  verdict: "junk" | "borderline" | "fine" | "unsure";
  cats: string[];
  by: "claude" | "human";
}
const labels = new Map<string, Label>();
const minedLabels = new Map<string, Label>();
for (const file of readdirSync(`${DATA}labels`).filter((f) => f.endsWith(".jsonl")).sort()) {
  const target = file === "mined.jsonl" ? minedLabels : labels;
  for (const line of lines(`${DATA}labels/${file}`)) {
    const label: Label = JSON.parse(line);
    if (label.by === "human" || target.get(label.id)?.by !== "human") target.set(label.id, label);
  }
}

interface Case {
  post: Post;
  label: Label;
  score: number;
  kind?: Kind;
  tokens: number;
  refused: boolean;
}
const toCases = (map: Map<string, Label>): Case[] => {
  const out: Case[] = [];
  for (const label of map.values()) {
    const post = posts.get(label.id);
    if (post && label.verdict !== "unsure") out.push({ post, label, score: 0, tokens: 0, refused: false });
  }
  return out;
};
const cases = toCases(labels);
const minedCases = args.has("--suite") ? toCases(minedLabels) : [];
const syntheticCases: Case[] = args.has("--suite")
  ? SYNTHETIC_CASES.map((s) => ({ post: s.post, label: { id: s.id, verdict: s.verdict, cats: s.cats, by: "human" }, score: 0, tokens: 0, refused: false }))
  : [];

// Judging. No reader exemptions apply here, and the input never gets a `now`.
const q = hash({ model, questions: QUESTIONS });
const cache = new Map<string, { p: Odds | null; t: number }>();
try {
  for (const line of lines(ODDS)) {
    const { i, q: question, p, t } = JSON.parse(line);
    cache.set(`${i}:${question}`, { p, t });
  }
} catch {}

let key: string | undefined;
function apiKey() {
  key ??= /^GEMINI_API_KEY=(.*)$/m.exec(readFileSync(`${import.meta.dir}/../.env.local`, "utf8"))?.[1]?.trim();
  if (!key) throw new Error("No GEMINI_API_KEY in .env.local");
  return key;
}

let asked = 0;
const missing: string[] = [];

async function ask(c: Case, initialInput: Input): Promise<{ p: Odds | null; t: number } | undefined> {
  let input = initialInput;
  for (let attempt = 0; attempt < 6; attempt++) {
    const a = await decide(input, apiKey(), model);
    if (a.kind === "judged" || a.kind === "refused") return { p: a.kind === "judged" ? a.odds : null, t: a.tokens };
    if (a.kind === "bad-media" && input.length > 1) {
      input = textOnlyInput(input);
      continue;
    }
    if (a.kind === "wait") await sleep(a.ms);
    else if (a.kind === "failed" && a.retry) await sleep(2000 * 2 ** attempt);
    else if (a.kind === "bad-key") throw new Error(`Google rejected GEMINI_API_KEY: ${a.message}`);
    else return void console.warn(`skipped ${c.post.id}: ${a.kind}: ${a.message}`);
  }
  console.warn(`skipped ${c.post.id}: still failing after 6 attempts`);
}

async function judge(c: Case) {
  const sure = settled(c.post);
  let answer: { p: Odds | null; t: number } | undefined = sure && { p: { [sure]: 1 }, t: 0 };
  if (!answer) {
    const input = buildInput(c.post);
    const i = hash(input);
    answer = cache.get(`${i}:${q}`);
    if (!answer && args.has("--dry")) return void missing.push(c.post.id);
    if (!answer) {
      answer = await ask(c, input);
      if (!answer) return;
      asked++;
      cache.set(`${i}:${q}`, answer);
      appendFileSync(ODDS, `${JSON.stringify({ i, q, p: answer.p, t: answer.t })}\n`);
    }
  }
  const { p, kind } = junk(answer.p ?? {}, () => true);
  Object.assign(c, { score: answer.p ? p : 1, kind: answer.p ? kind : "nsfw", tokens: answer.t, refused: !answer.p });
}

const allToJudge = [...cases, ...minedCases, ...syntheticCases];
const queue = [...allToJudge];
await Promise.all(Array.from({ length: 14 }, async () => { for (let c = queue.shift(); c; c = queue.shift()) await judge(c); }));

if (args.has("--dry")) {
  console.log(`${allToJudge.length - missing.length} of ${allToJudge.length} cases need no request; ${missing.length} would be asked.`);
  if (missing.length) console.log(missing.join("\n"));
  process.exit(missing.length ? 1 : 0);
}

// Scoring

const STRICTNESS = [["Relaxed", 0.01, CUTS.relaxed], ["Balanced", 0.03, CUTS.balanced], ["Strict", 0.07, CUTS.strict]] as const;
const fmt = (n: number) => n.toLocaleString("en-US");
const pct = (k: number, n: number) => (n ? Math.round((100 * k) / n) : 0);
const of = (set: Case[], verdicts: string[]) => set.filter((c) => verdicts.includes(c.label.verdict));
const hidden = (set: Case[], cut: number) => set.filter((c) => c.score > cut).length;
/** The score of the real post at this rank: about `rate` of real posts score above it. */
function fit(set: Case[], rate: number) {
  const scores = of(set, ["fine"]).map((c) => c.score).sort((a, b) => b - a);
  return scores[Math.floor(rate * scores.length)] ?? 0;
}

function table(fitOn: Case[], measure: Case[]) {
  const [real, junkSet, either] = [of(measure, ["fine"]), of(measure, ["junk"]), of(measure, ["junk", "borderline"])];
  for (const [name, rate] of STRICTNESS) {
    const cut = fit(fitOn, rate);
    const cell = (set: Case[]) => `${pct(hidden(set, cut), set.length)}% of ${set.length}`;
    console.log(`  ${name.padEnd(11)}${cut.toFixed(3)}${cell(real).padStart(13)}    ${cell(junkSet).padEnd(10)}    ${cell(either)}`);
  }
}

function aucs(set: Case[]) {
  const items = set
    .filter((c) => c.label.verdict === "junk" || c.label.verdict === "fine")
    .sort((a, b) => b.score - a.score);
  const pos = items.filter((c) => c.label.verdict === "junk").length;
  const neg = items.length - pos;
  if (!pos || !neg) return { roc: 0, pr: 0 };
  let tp = 0, fp = 0, roc = 0, pr = 0;
  for (const c of items) {
    if (c.label.verdict === "junk") {
      tp++;
      pr += tp / (tp + fp);
    } else {
      fp++;
      roc += tp;
    }
  }
  return { roc: roc / (pos * neg), pr: pr / pos };
}

const count = (set: Case[]) => `${of(set, ["junk"]).length} junk, ${of(set, ["borderline"]).length} borderline, ${of(set, ["fine"]).length} real`;
const heldOut = (c: Case) => new Bun.CryptoHasher("sha1").update(c.post.id).digest()[0]! % 3 === 0;
const { roc, pr } = aucs(cases);
const balCut = fit(cases, 0.03);
const junkCaught = of(cases, ["junk"]).filter((c) => c.score > balCut);
const labelGroups = (cats: string[]) => new Set(cats.map((k) => (k === "ad" ? "ads" : k in KINDS ? KINDS[k as Kind].group : undefined)).filter(Boolean));
const groupMatch = junkCaught.filter((c) => c.kind && labelGroups(c.label.cats).has(KINDS[c.kind].group)).length;

console.log(`Model: ${model}`);
console.log(`${fmt(cases.length)} labeled posts: ${count(cases)}. ROC-AUC ${roc.toFixed(4)}, PR-AUC ${pr.toFixed(4)}, group-match ${pct(groupMatch, junkCaught.length)}% (${groupMatch}/${junkCaught.length}).\n`);
console.log("All posts:\n  setting    cut    real hidden   junk caught   junk+borderline caught");
table(cases, cases);
console.log("\nHeld-out third (cuts fit on the other two thirds):");
table(cases.filter((c) => !heldOut(c)), cases.filter(heldOut));

const second = cases.filter((c) => seenIn[1]?.has(c.post.id) && !seenIn[0]?.has(c.post.id));
console.log(`\nSecond account, at the shipped cuts (${fmt(second.length)} posts the first didn't see: ${count(second)}):`);
console.log("  setting    cut    real hidden     junk caught    borderline caught");
for (const [name, , cut] of STRICTNESS) {
  const [real, junkSet, borderline] = [of(second, ["fine"]), of(second, ["junk"]), of(second, ["borderline"])];
  const r = hidden(real, cut);
  const j = hidden(junkSet, cut);
  const realCell = `${real.length ? ((100 * r) / real.length).toFixed(1) : "0.0"}% (${r}/${real.length})`;
  const junkCell = `${pct(j, junkSet.length)}% (${j}/${junkSet.length})`;
  console.log(`  ${name.padEnd(11)}${cut.toFixed(3)}  ${realCell.padEnd(16)}${junkCell.padEnd(15)}${pct(hidden(borderline, cut), borderline.length)}%`);
}

if (args.has("--groups")) {
  console.log(`\nPer-group at Balanced (cut=${balCut.toFixed(3)}):`);
  console.log("  group        junk caught    FP attributed");
  for (const g of GROUP_IDS) {
    const gJunk = of(cases, ["junk"]).filter((c) => labelGroups(c.label.cats).has(g));
    const gCaught = gJunk.filter((c) => c.score > balCut).length;
    const gFp = of(cases, ["fine"]).filter((c) => c.score > balCut && c.kind && KINDS[c.kind].group === g).length;
    console.log(`  ${g.padEnd(13)}${`${pct(gCaught, gJunk.length)}% (${gCaught}/${gJunk.length})`.padEnd(15)}${gFp}`);
  }
}

if (args.has("--suite")) {
  for (const [title, set] of [["Mined real hard cases", minedCases], ["Synthetic adversarial & FP traps", syntheticCases]] as const) {
    const [real, junkSet] = [of(set, ["fine"]), of(set, ["junk"])];
    const r = hidden(real, balCut);
    const j = hidden(junkSet, balCut);
    console.log(`\n${title} at Balanced (${balCut.toFixed(3)}): junk caught ${pct(j, junkSet.length)}% (${j}/${junkSet.length}), real hidden ${pct(r, real.length)}% (${r}/${real.length}).`);
    for (const c of junkSet.filter((x) => x.score <= balCut)) {
      console.log(`  MISS ${c.score.toFixed(3)} (${c.kind ?? ""}) ${c.post.id} [${c.label.cats.join(",")}] @${c.post.author.handle}`);
    }
    for (const c of real.filter((x) => x.score > balCut)) {
      console.log(`  FP   ${c.score.toFixed(3)} (${c.kind ?? ""}) ${c.post.id} @${c.post.author.handle} ${c.post.text.replace(/\s+/g, " ").slice(0, 70)}`);
    }
  }
}

// A case "settled without asking" cost no tokens: the sure things, and any refusal Google didn't bill.
const billed = cases.filter((c) => c.tokens > 0);
const perPost = Math.round(billed.reduce((sum, c) => sum + c.tokens, 0) / (billed.length || 1));
console.log(`\n${cases.length - billed.length} settled without asking; ${cases.filter((c) => c.refused).length} refused.`);
console.log(`Tokens per post asked ${perPost}: $${(perPost * 1000 * DOLLARS_PER_TOKEN).toFixed(3)} per 1,000 posts.`);
console.log(`${asked} new requests.`);

if (args.has("--misses")) {
  const show = (c: Case) =>
    `  ${c.score.toFixed(3)}  ${(c.kind ?? "").padEnd(15)} ${c.post.id}  ${c.label.verdict} ${c.label.cats.join(",")}  @${c.post.author.handle}  ${c.post.text.replace(/\s+/g, " ").slice(0, 80)}`;
  const byScore = (a: Case, b: Case) => b.score - a.score;
  console.log(`\nMissed junk at Balanced (${balCut.toFixed(3)}):`);
  for (const c of of(cases, ["junk"]).filter((c) => c.score <= balCut).sort(byScore)) console.log(show(c));
  console.log("\nReal posts hidden at Balanced:");
  for (const c of of(cases, ["fine"]).filter((c) => c.score > balCut).sort(byScore)) console.log(show(c));
}
