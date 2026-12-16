// What the eval and the review page share: recorded posts, where each was seen, and the labels.
//
// Labels are in eval/data/labels/<split>/<sample>.jsonl, and their folder is what they're for:
//   dev/    tune on these: the wording, the input, the cuts.
//   test/   never tuned on. An author is only ever in one split, so a farm's habits can't leak.
// The sample is how the posts were picked, so it decides what they can measure:
//   feed     every stranger's post a home feed served, in order: real rates. These set the feed's CUTS.
//   replies  the replies under opened posts, in order: real rates, for threads. With the mined replies, these set theirs.
//   mined    found by looking for them, for the rare kinds and the hard real posts: never rates.
// labels/reader-<n>.jsonl is the reader's own blind verdicts, a file per round. One look at a hard post is a coin
// half in the air, so a verdict replaces the label only once two rounds have judged the post.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { Post } from "../src/filter";
import { inScope, joinParents, mergePost, readPosts } from "../src/x";

export const DATA = `${import.meta.dir}/data/`;
export const SPLITS = ["dev", "test"] as const;
export const SAMPLES = ["feed", "replies", "mined"] as const;
export type Split = (typeof SPLITS)[number];
export type Sample = (typeof SAMPLES)[number];
export type Verdict = "junk" | "borderline" | "fine" | "unsure";

export interface Label {
  id: string;
  verdict: Verdict;
  /** Most important first. `other` is junk no kind covers. */
  cats: string[];
  evidence?: string[];
  why?: string;
  /** Fine, but the reader isn't interested: a matter of topic, which the filter leaves alone. */
  notForMe?: boolean;
  by: "claude" | "human";
}
export interface Labeled extends Label {
  split: Split;
  sample: Sample;
}

export const jsonl = <T>(path: string): T[] =>
  existsSync(path) ? readFileSync(path, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)) : [];

export interface Recorded {
  post: Post;
  /** Paths it was drawn at and judged on, such as "/home", "/search?q=…" or "/someone/status/1". */
  pages: Set<string>;
}

/** Recorded posts by id, one copy each, merged the way the extension merges them. */
export function recorded(): Map<string, Recorded> {
  const posts = new Map<string, Recorded>();
  for (const file of readdirSync(DATA).filter((f) => /^x-recording-.*\.jsonl$/.test(f)).sort()) {
    for (const entry of jsonl<{ type: string; body: string; page: string }>(DATA + file)) {
      if (entry.type !== "response") continue;
      for (const p of readPosts(entry.body)) {
        const kept = posts.get(p.id);
        if (kept) mergePost(kept.post, p);
        else posts.set(p.id, { post: p, pages: new Set() });
        if (inScope(entry.page.split("?")[0]!, p.id)) posts.get(p.id)!.pages.add(entry.page);
      }
    }
  }
  joinParents([...posts.values()].map((r) => r.post), (id) => posts.get(id)?.post);
  return posts;
}

export function labels(): Map<string, Labeled> {
  const all = new Map<string, Labeled>();
  for (const split of SPLITS) {
    for (const sample of SAMPLES) {
      for (const l of jsonl<Label>(`${DATA}labels/${split}/${sample}.jsonl`)) {
        const other = all.get(l.id);
        if (other && other.split !== split) throw new Error(`${l.id} is labeled in both dev and test`);
        all.set(l.id, { ...l, split, sample });
      }
    }
  }
  for (const [id, verdicts] of reader()) {
    const kept = all.get(id);
    if (!kept || verdicts.length < 2) continue;
    const last = verdicts.at(-1)!;
    const steady = verdicts.every((v) => v.verdict === last.verdict);
    all.set(id, { ...kept, ...last, verdict: steady ? last.verdict : "borderline", by: "human" });
  }
  return all;
}

export const readerRound = (n: number) => `${DATA}labels/reader-${n}.jsonl`;

/** The reader's verdicts on each post, one per round, oldest first. */
export function reader(): Map<string, Label[]> {
  const all = new Map<string, Label[]>();
  for (let n = 1; existsSync(readerRound(n)); n++) {
    // A changed answer is appended, so the last line for a post is the one that counts.
    for (const [id, l] of new Map(jsonl<Label>(readerRound(n)).map((l) => [l.id, l]))) all.set(id, [...(all.get(id) ?? []), l]);
  }
  return all;
}

/** A playable file for each recorded video, by its poster's address: the smallest, since it's only for looking. */
export function videos(): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of readdirSync(DATA).filter((f) => /^x-recording-.*\.jsonl$/.test(f))) {
    for (const entry of jsonl<{ type: string; body: string }>(DATA + file)) {
      if (entry.type !== "response" || !entry.body.includes("video/mp4")) continue;
      JSON.parse(entry.body, (_, v) => {
        if (v?.media_url_https && v.video_info?.variants) {
          const mp4 = v.video_info.variants
            .filter((x: any) => x.content_type === "video/mp4")
            .sort((a: any, b: any) => (a.bitrate ?? 0) - (b.bitrate ?? 0))[0];
          if (mp4) found.set(v.media_url_https, mp4.url);
        }
        return v;
      });
    }
  }
  return found;
}
