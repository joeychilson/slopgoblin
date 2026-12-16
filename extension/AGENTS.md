# Slop Goblin for Chrome

## Invariants

- One place per rule, in `src/`. What's hidden, and what Google is never asked about: `rules.ts`. The question, the
  kinds and how a verdict reads: `filter.ts`. What's stored, where, and the migration from 0.4: `store.ts`. Everything
  specific to X: `x.ts`. Reshape these rather than adding a second way beside one.
- Posts are read from X's data, not its markup. `page.ts` runs in X's page before X's scripts and hands the content
  script a copy of each GraphQL response, except direct messages and chats (matched on the operation name). It never
  changes what X sees, throws into X's code, or delays a request.
- X serves two sites at x.com, the old one and a rewrite (December 2026), and `x.ts` reads both: their data and their
  markup. A cell is the box around one post. On the rewrite that's the post itself, so the bar is drawn inside it and
  its clicks must not reach X, which would open the post. A page opened by its address there carries its first posts in
  its own scripts, read as text and never run, and its list is left alone until React has it (`data-virtualized`).
- Answers are cached; verdicts never are. IndexedDB keeps the model's odds by post id for 30 days, with
  `FILTER_VERSION`, and `rules.ts` decides from them and the settings each time, so a settings change asks Google
  nothing.
- Hidden posts in a row share one row: the first draws it and the rest take no height, which X's list allows (it
  spaces a thread's replies with empty cells itself, and a run reads across those). The run's row is a toggle: Show
  unrolls the posts under it, and Hide puts all of them back, with any opened from it. A post hidden again rejoins its
  run.
- The popup is plain TypeScript, drawn straight from storage, so it opens with no flash. Rows update in place by post
  id, so an open menu and keyboard focus survive live updates. The toolbar badge is the only count of hidden posts.
- The look is "Arcade": cream and navy, one yellow accent, pixel-stepped corners, and one color per group wherever the
  group is named. The goblin is pixel art: its frames swap with `steps()` and never tween.

## Trust boundaries

- The API key lives only in `chrome.storage.local.apiKey`, and leaves only as the `x-goog-api-key` header to
  generativelanguage.googleapis.com. The scripts in X's pages never read it. `test/key.test.ts` holds this.
- Upgrades never lose data. No `clear()` on any storage area, and no old key removed before its new value is written:
  storage from every published version, 0.1 to 0.4, migrates. `test/migration.test.ts` holds this.
- X's page can script the bar: only trusted clicks (`event.isTrusted`) act on it.
- Everything sent to Google or stored is listed in `PRIVACY.md` at the repo root. Change both together, and the data
  usage answers in the Chrome Web Store dashboard.

## The filter

- Two parallel Gemini Decision 2 (`gemini-decision-2`) questions per post: a 26-option `choice` (25 kinds of junk in 10
  groups, or `fine`) and a 4-level `score` rubric. A post's score combines the sum over enabled kinds with the normalized
  rubric (`sum^0.7 * (0.05 + 0.95 * score)^0.3`), and it's hidden when above the strictness's cut (`CUTS`, fit on `dev` to
  hide 1, 3 and 7 in 100 real posts in a feed, with higher ones for the replies under a post, where junk is rarer). Posts Google refuses count as NSFW. Ads and betting brands' own accounts are hidden
  without asking. X's other labels (paid partnership, AI media, parody) are facts for the model: as shortcuts they hid
  real posts.
- `QUESTION`, `RUBRIC` and `describePost` are tuned with `mise run eval`. After any change, raise `FILTER_VERSION`, refit
  `CUTS`, and update the strictness lines in `popup.ts`, the README's table and the site's demo.
- The eval's real data stays in gitignored `eval/data/`: X recordings (`mise run record`), labels by split and sample
  (`eval/LABELING.md`, `eval/data.ts`), the reader's blind verdicts (`mise run review`) and an answer cache keyed by
  request hash. Tune on `dev` only. `--test` is for confirming a finished change: a wording that won big on `dev` once
  lost there. `eval/synthetic.jsonl` is 157 made-up pairs, junk and a fine near-twin. The key is `GEMINI_API_KEY` in
  `.env.local`.
- Junk is thoughtless, whatever the topic: cover up the clip, picture or quote that isn't the author's, and if nothing of
  theirs is left, it's junk. The `recycled` text and the rubric say this, and `eval/LABELING.md` spells it out.
- Baseline (Gemini Decision 2, `FILTER_VERSION` 4) on `test`, gathered December 15, 2026. Feed, 498 posts (89 junk, 56
  borderline, 353 real): Relaxed hides 1.4% of real posts and catches 69% of junk, Balanced 4.0% and 81%, Strict 10.5%
  and 91%; average precision 0.877. Replies, 520 (21, 33, 466): Balanced hides 3.9% and catches 81%. The replies' totals
  were seen before their cuts were chosen, so they flatter a little. Its authors are all new to `dev`. When it's been
  looked at a few times, move it into `dev` and gather another. About 2,100 input tokens a post: 21¢ per 1,000.

## Verification

- `mise run verify`: type check and the tests, under 10 s. The tests hold only the hazards: the migration, the key,
  what's hidden and never sent, and how X's data reads. Their fixtures are made-up accounts.
- Only x.com shows whether X still reads right. Load `dist/` unpacked and scroll home, a search, a thread and a
  profile (never judged), in X's light and dark themes, on both of X's sites with an account on each. When `x.ts`
  reads something new, add it to the fixtures.
- After a change to the popup or the feed's bar, retake `../.github/screenshots/popup-*.png` and the store listing's
  screenshots.
- `mise run release` builds `build/release/slopgoblin.zip` and publishes `extension-v<version>` on GitHub, to upload
  in the Chrome Web Store dashboard. The notes are the changelog: the commit subjects since the last release, so write
  each one as what a reader notices, in plain words.
