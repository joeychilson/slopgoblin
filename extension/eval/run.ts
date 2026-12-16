// The filter's measure. Recorded X responses go through the extension's own reader, input builder,
// sure things and score, and are scored against labels it never sees (LABELING.md, data.ts).
// Answers are cached by a hash of the exact request, so an unchanged filter sends nothing.
//
//   mise run eval             the dev split, the made-up suite, and the cuts dev would set
//   mise run eval --test      the test split at the shipped cuts. For a finished change, not for tuning
//   mise run eval --misses    also list the mistakes at Balanced (dev only)
//   mise run eval --dry       count what would be asked, and ask nothing

import { appendFileSync, readFileSync } from "node:fs";
import { buildInput, CUTS, decide, DOLLARS_PER_TOKEN, GROUP_IDS, GROUPS, junk, KINDS, MODEL, QUESTIONS, settled, textOnlyInput, type Group, type Input, type Kind, type Odds, type Place, type Post, type Strictness } from "../src/filter";
import { placeOf } from "../src/x";
import { DATA, jsonl, labels, reader, recorded, SAMPLES, type Labeled } from "./data";
import { madeUp } from "./synthetic";

const args = new Set(Bun.argv.slice(2));
const split = args.has("--test") ? "test" : "dev";
const ODDS = `${DATA}odds.jsonl`;
const hash = (v: unknown) => new Bun.CryptoHasher("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 24);

interface Case {
  post: Post;
  label: Pick<Labeled, "id" | "verdict" | "cats" | "sample"> & { tests?: string };
  odds: Odds;
  tokens: number;
}

const posts = recorded();
const real: Case[] = [...labels().values()]
  .filter((l) => l.split === split && l.verdict !== "unsure" && posts.has(l.id))
  .map((label) => ({ post: posts.get(label.id)!.post, label, odds: {}, tokens: 0 }));
const suite: Case[] = madeUp().map(({ id, verdict, cats, tests, post }) => ({ post, label: { id, verdict, cats, sample: "mined", tests }, odds: {}, tokens: 0 }));

// Judging. No reader exemptions apply here, and the input never gets a `now`.

const q = hash({ model: MODEL, questions: QUESTIONS });
const cache = new Map(jsonl<{ i: string; q: string; p: Odds | null; t: number }>(ODDS).map((a) => [`${a.i}:${a.q}`, a]));
const key = /^GEMINI_API_KEY=(.*)$/m.exec(readFileSync(`${import.meta.dir}/../.env.local`, "utf8"))?.[1]?.trim() ?? "";

async function ask(input: Input): Promise<{ p: Odds | null; t: number } | undefined> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const a = await decide(input, key);
    if (a.kind === "judged") return { p: a.odds, t: a.tokens };
    if (a.kind === "refused") return { p: null, t: a.tokens };
    if (a.kind === "bad-key") throw new Error(`Google rejected GEMINI_API_KEY: ${a.message}`);
    if (a.kind === "bad-media" && input.length > 1) input = textOnlyInput(input);
    else if (a.kind === "wait") await Bun.sleep(a.ms);
    else if (a.kind === "failed" && a.retry) await Bun.sleep(1000 * 2 ** attempt);
    else return void console.warn(`skipped: ${a.message}`);
  }
}

let asked = 0;
let unasked = 0;
const judged: Case[] = [];
async function judge(c: Case) {
  const sure = settled(c.post);
  if (sure) return void judged.push({ ...c, odds: { [sure]: 1 } });
  const input = buildInput(c.post);
  const id = `${hash(input)}:${q}`;
  let a = cache.get(id);
  if (!a && args.has("--dry")) return void unasked++;
  if (!a) {
    const answer = await ask(input);
    if (!answer) return;
    asked++;
    a = { i: hash(input), q, ...answer };
    cache.set(id, a);
    appendFileSync(ODDS, `${JSON.stringify(a)}\n`);
  }
  judged.push({ ...c, odds: a.p ?? { nsfw: 1 }, tokens: a.t });
}
const queue = [...real, ...suite];
await Promise.all(Array.from({ length: 14 }, async () => { for (let c = queue.shift(); c; c = queue.shift()) await judge(c); }));
if (args.has("--dry")) {
  console.log(`${unasked} of ${real.length + suite.length} would be asked.`);
  process.exit();
}

// Scoring

/** Where the post was judged. One seen both ways counts as the feed's. */
const placed = (c: Case): Place => { const pages = posts.get(c.post.id)?.pages; return pages?.size && [...pages].every((p) => placeOf(p) === "replies") ? "replies" : "feed"; };
const hides = (c: Case, s: Strictness = "balanced", kinds: (k: Kind) => boolean = all) => score(c, kinds) > CUTS[placed(c)][s];
const all = () => true;
const score = (c: Case, hide: (k: Kind) => boolean = all) => junk(c.odds, hide).p;
const is = (verdict: string) => (c: Case) => c.label.verdict === verdict;
const groupsOf = (c: Case) => new Set(c.label.cats.flatMap((k) => (k in KINDS ? [KINDS[k as Kind].group] : [])));

/** "87% (74–94)": a share, with its 95% Wilson interval, because most of these sets are small. */
function share(k: number, n: number) {
  if (!n) return "–";
  const [p, z] = [k / n, 1.96];
  const mid = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  const f = (x: number) => (100 * x).toFixed(n >= 200 && p < 0.2 ? 1 : 0);
  return `${f(p)}% (${f(Math.max(0, mid - half))}–${f(Math.min(1, mid + half))})`;
}
const rate = (set: Case[], hit: (c: Case) => boolean) => share(set.filter(hit).length, set.length);
const row = (name: string, cells: string[]) => console.log(`  ${name.padEnd(30)}${cells.map((c) => c.padEnd(18)).join("")}`.trimEnd());

/** Average precision: how well junk ranks above real posts, whatever the cut. 1 is perfect. */
function averagePrecision(set: Case[]) {
  let hits = 0;
  let sum = 0;
  set.filter((c) => !is("borderline")(c)).sort((a, b) => score(b) - score(a)).forEach((c, i) => { if (is("junk")(c)) sum += ++hits / (i + 1); });
  return hits ? sum / hits : 0;
}

const strictness = Object.keys(CUTS.feed) as Strictness[];
const ours = judged.filter((c) => !c.label.tests);
console.log(`${MODEL}, ${split} split, at the shipped cuts. Brackets are 95% intervals.\n`);
for (const sample of SAMPLES) {
  const set = ours.filter((c) => c.label.sample === sample);
  if (!set.length) continue;
  const [junkSet, borderline, fine] = [set.filter(is("junk")), set.filter(is("borderline")), set.filter(is("fine"))];
  console.log(`${sample}: ${junkSet.length} junk, ${borderline.length} borderline, ${fine.length} real. Average precision ${averagePrecision(set).toFixed(3)}`);
  row("", strictness.map((s) => (sample === "mined" ? s : `${s} ${CUTS[sample][s]}`)));
  row("real posts hidden", strictness.map((s) => rate(fine, (c) => hides(c, s))));
  row("junk caught", strictness.map((s) => rate(junkSet, (c) => hides(c, s))));
  row("borderline hidden", strictness.map((s) => rate(borderline, (c) => hides(c, s))));
  row("hidden posts that were real", strictness.map((s) => rate(set.filter((c) => hides(c, s)), is("fine"))));
  console.log();
}

const junkAll = ours.filter(is("junk"));
console.log("By group at Balanced, every sample:");
row("", ["junk caught", "named right", "real posts blamed"]);
for (const g of GROUP_IDS) {
  const set = junkAll.filter((c) => groupsOf(c).has(g));
  const caught = set.filter((c) => hides(c));
  const named = (c: Case) => groupsOf(c).has(KINDS[junk(c.odds, all).kind!].group);
  row(GROUPS[g].name, [rate(set, (c) => hides(c)), rate(caught, named), String(ours.filter((c) => is("fine")(c) && hides(c) && KINDS[junk(c.odds, all).kind!].group === g).length)]);
}

// The switches: one group off at a time, over the junk each choice leaves behind or lets through.
const tally = { kept: [0, 0], freed: [0, 0] };
for (const g of GROUP_IDS) {
  const hide = (k: Kind) => KINDS[k].group !== (g as Group);
  for (const c of junkAll.filter((c) => hides(c) && groupsOf(c).size)) {
    const groups = groupsOf(c);
    const t = !groups.has(g) ? undefined : groups.size > 1 ? tally.kept : tally.freed;
    if (!t) continue;
    t[1]!++;
    if (hides(c, "balanced", hide) === groups.size > 1) t[0]!++;
  }
}
console.log("\nSwitching off a caught post's group at Balanced:");
row("still hidden for another reason", [share(tally.kept[0]!, tally.kept[1]!)]);
row("shown when that was the only one", [share(tally.freed[0]!, tally.freed[1]!)]);

// Not a rate: the reader mostly judged posts the labelers split on, the hardest ones.
const verdicts = reader();
const read = ours.filter((c) => verdicts.has(c.post.id));
if (read.length) {
  console.log(`\nBeside the reader's own latest verdicts, on ${read.length} mostly disputed posts, at Balanced:`);
  row("", ["hidden", "label agrees"]);
  for (const v of ["junk", "borderline", "fine"]) {
    const set = read.filter((c) => verdicts.get(c.post.id)!.at(-1)!.verdict === v);
    row(`reader says ${v}`, [rate(set, (c) => hides(c)), rate(set, is(v))]);
  }
}

const pairs = judged.filter((c) => c.label.tests);
const right = new Set(pairs.filter((c) => hides(c) === is("junk")(c)).map((c) => c.label.id));
const twins = pairs.filter(is("junk"));
console.log("\nMade-up pairs at Balanced:");
row("junk caught", [rate(twins, (c) => right.has(c.label.id))]);
row("fine twin hidden", [rate(pairs.filter(is("fine")), (c) => !right.has(c.label.id))]);
row("both right", [rate(twins, (c) => right.has(c.label.id) && right.has(c.label.id.replace(/a$/, "b")))]);
if (args.has("--misses")) for (const c of pairs.filter((c) => !right.has(c.label.id))) console.log(`  ${is("junk")(c) ? "missed" : "hidden"} ${score(c).toFixed(3)}  ${c.label.id.padEnd(20)}${(junk(c.odds, all).kind ?? "").padEnd(17)}${c.label.tests}`);

if (split === "dev") {
  // Only a feed sample has a real feed's mix, so only it can set the cuts.
  const scores = ours.filter((c) => c.label.sample === "feed" && is("fine")(c)).map((c) => score(c)).sort((a, b) => b - a);
  console.log(`\nCuts that hide 1, 3 and 7 in 100 real posts from dev's feed: ${[0.01, 0.03, 0.07].map((r) => (scores[Math.floor(r * scores.length)] ?? 0).toFixed(3)).join(", ")}`);
}
const billed = judged.filter((c) => c.tokens > 0);
const perPost = billed.reduce((sum, c) => sum + c.tokens, 0) / (billed.length || 1);
console.log(`${Math.round(perPost)} tokens a post: ${(perPost * 1000 * DOLLARS_PER_TOKEN * 100).toFixed(0)}¢ per 1,000. ${asked} new requests.`);

if (args.has("--misses") && split === "dev") {
  const show = (c: Case) => console.log(`  ${score(c).toFixed(3)}  ${(junk(c.odds, all).kind ?? "").padEnd(16)}${c.post.id}  ${c.label.sample}  ${c.label.cats.join(",")}  @${c.post.author.handle}  ${c.post.text.replace(/\s+/g, " ").slice(0, 90)}`);
  const byScore = (a: Case, b: Case) => score(b) - score(a);
  console.log("\nMissed junk at Balanced:");
  junkAll.filter((c) => !hides(c)).sort(byScore).forEach(show);
  console.log("\nReal posts hidden at Balanced:");
  ours.filter((c) => is("fine")(c) && hides(c)).sort(byScore).forEach(show);
}
