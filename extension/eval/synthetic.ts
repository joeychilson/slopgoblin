// The made-up suite, synthetic.jsonl: every account and post is invented. Cases come in pairs that
// look alike, `1a` junk and `1b` its fine twin, so no surface cue passes both. They cover kinds too
// rare to sample and the ordinary posts most like them. They never set CUTS, and their rates mean
// nothing for a feed. Written from LABELING.md alone, without sight of the filter's wording, and
// kept only where a second judge, shown them shuffled and unlabeled, agreed.

import type { Account, Card, Media, Post } from "../src/filter";
import { jsonl, type Verdict } from "./data";

interface Who extends Partial<Account> {
  handle: string;
  name: string;
  joined?: string;
  badge?: any;
}
interface Told {
  author: Who;
  text: string;
  posted?: string;
  note?: string;
  media?: (Omit<Media, "image"> & { image?: string })[];
}
export interface MadeUp extends Told {
  id: string;
  verdict: Extract<Verdict, "junk" | "fine">;
  cats: string[];
  /** What makes it hard. */
  tests: string;
  counts?: Partial<Post["counts"]>;
  card?: Card;
  poll?: string[];
  article?: Post["article"];
  quote?: Told;
  replyTo?: Told;
}

const account = ({ joined, badge, ...a }: Who): Account => ({
  id: `made-up-${a.handle}`,
  bio: "",
  blue: false,
  youFollow: false,
  ...(joined && { createdAt: `${joined}T00:00:00.000Z` }),
  ...(badge && { badge: { type: "BusinessLabel", text: badge } }),
  ...a,
});

const post = (id: string, t: Told, more: Partial<Post> = {}): Post => ({
  id,
  author: account(t.author),
  createdAt: `${t.posted ?? "2026-12-12"}T15:00:00.000Z`,
  text: t.text,
  media: (t.media ?? []).map((m) => ({ ...m, image: "" })),
  ...(t.note && { note: { text: t.note } }),
  paidPromotion: false,
  aiMedia: false,
  sensitive: false,
  promoted: false,
  counts: { views: 0, likes: 0, replies: 0, reposts: 0, quotes: 0, ...more.counts },
  ...more,
});

export const madeUp = () =>
  jsonl<MadeUp>(`${import.meta.dir}/synthetic.jsonl`).map((c) => ({
    ...c,
    post: post(c.id, c, {
      counts: { views: 0, likes: 0, replies: 0, reposts: 0, quotes: 0, ...c.counts },
      ...(c.poll ? { card: { poll: c.poll } } : c.card && { card: c.card }),
      ...(c.article && { article: c.article }),
      ...(c.quote && { quote: post(`${c.id}-quoted`, c.quote) }),
      ...(c.replyTo && { replyTo: { handle: c.replyTo.author.handle, post: post(`${c.id}-parent`, c.replyTo) } }),
    }),
  }));
