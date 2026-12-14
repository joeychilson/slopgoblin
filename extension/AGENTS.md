# Slop Goblin for Chrome

## Invariants

- One place per rule, in `src/`. What's hidden, and what Google is never asked about: `rules.ts`. The question, the
  kinds and how a verdict reads: `filter.ts`. What's stored, where, and the migration from 0.4: `store.ts`. Everything
  specific to X: `x.ts`. Reshape these rather than adding a second way beside one.
- Posts are read from X's data, not its markup. `page.ts` runs in X's page before X's scripts and hands the content
  script a copy of each GraphQL response, except direct messages and chats (matched on the operation name). It never
  changes what X sees, throws into X's code, or delays a request.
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

- One multiple-choice question per post: 25 kinds of junk in 10 groups, or `fine`. A post's score is the sum over the
  kinds whose group is on, and it's hidden when that's over the strictness's cut (`CUTS`, fit to hide 1, 3 and 7 in
  100 real posts). Posts Google refuses count as NSFW. Ads, and posts X labels as a paid partnership, AI media, a
  betting brand or parody, go by the label without asking.
- `QUESTION`, the kinds' descriptions and `describePost` are tuned with `mise run eval`. After any change, raise
  `FILTER_VERSION`, refit `CUTS`, and update the strictness lines in `popup.ts`, the README's table and the site's demo.
- The eval's data is real people's posts, in `eval/data/`, which git ignores: X recordings, labels
  (`eval/LABELING.md`) and an answer cache keyed by the exact request, so an unchanged filter sends nothing. `--dry`
  counts requests; `--misses` lists the mistakes at Balanced. The key is `GEMINI_API_KEY` in `.env.local` here.
- Baseline, 1,221 labeled posts (136 junk, 892 real): Relaxed hides 1% of real posts and catches 78% of junk, Balanced
  3% and 85%, Strict 7% and 92%. On a second account's feed the cuts never saw, Balanced hides 7 of 344 real posts and
  catches 28 of 33 junk; with 33, treat ±6 points as noise. 1,907 input tokens a post: 19¢ per 1,000 on a paid key.

## Verification

- `mise run verify`: type check and the tests, under 10 s. The tests hold only the hazards: the migration, the key,
  what's hidden and never sent, and how X's data reads. Their fixtures are made-up accounts.
- Only x.com shows whether X still reads right. Load `dist/` unpacked and scroll home, a search, a thread and a
  profile (never judged), in X's light and dark themes. When `x.ts` reads something new, add it to the fixtures.
- After a change to the popup or the feed's bar, retake `../.github/screenshots/popup-*.png` and the store listing's
  screenshots.
- `mise run release` builds `build/release/slopgoblin.zip` and publishes `extension-v<version>` on GitHub, to upload
  in the Chrome Web Store dashboard. The notes are the changelog: the commit subjects since the last release, so write
  each one as what a reader notices, in plain words.
