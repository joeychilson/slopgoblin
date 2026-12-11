# Labeling posts

Labels say what a reader who hates junk would want gone. They are ours, never the model's: the
eval measures the model against them. Real posts and their labels live in `eval/data/`, which
git ignores.

## Format

Any `.jsonl` file in `eval/data/labels/`, one line per post. A human label beats Claude's;
otherwise the file that sorts last wins. `mise run review` writes yours to `labels/review.jsonl`.

```json
{"id": "2130973972237840506", "verdict": "junk", "cats": ["hoax", "clickbait"],
 "evidence": ["text", "account"], "why": "Death hoax cut off mid-sentence, tiny account, 1M views", "by": "claude"}
```

- `verdict`: `junk` (clearly a category below), `borderline` (has the trait mildly, or people
  would disagree; what Strict hides), `fine`, or `unsure` (can't tell without more context).
- `cats`: 1–3 ids from below, most important first. Empty when `fine`.
- `evidence`: what it took to tell: `text`, `image`, `video`, `account`, `link`, `note`, `quote`.
- `by`: `claude` or `human`. A human label always wins.

## Categories

| Group      | id               | What it is                                                                                                                                                  |
| ---------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ads        | `ad`             | An ad X promotes.                                                                                                                                           |
|            | `sponsored`      | Paid promotion, disclosed or not: brand deals, placements, posts that read as paid for.                                                                    |
|            | `affiliate`      | Affiliate or referral links, discount codes, product pushing for a cut.                                                                                    |
| Grifts     | `crypto`         | Coin, token or memecoin shilling, contract addresses, airdrops, "100x", pump calls, paid signals.                                                          |
|            | `guru`           | Selling courses, coaching, newsletters or groups; "comment X and I'll DM you"; hustle flexing as a funnel.                                                 |
|            | `giveaway`       | "RT + follow to win", cash giveaways, follow trains.                                                                                                        |
|            | `scam`           | Phishing, fake support, wallet drainers, too-good-to-be-true offers.                                                                                       |
| Gambling   | `gambling`       | Sportsbooks, casinos and prediction markets: odds placements, betting picks, casino overlays, Polymarket or Kalshi posts dressed as news. `junk` when the post itself promotes it, or the account is a betting brand's own. A sponsor in the bio alone doesn't count: judge the post on its own. |
| Bait       | `engagement_bait`| Asks for engagement: like/RT if, "follow for more", "tag someone", "agree?", "wrong answers only".                                                         |
|            | `reply_farm`     | A reply that exists to be seen: generic praise, emoji or "This!" under a viral post, off-topic self-promotion.                                             |
|            | `clickbait`      | A hook that withholds or exaggerates: "you won't believe", sentences cut off at the reveal, melodramatic 🚨 headlines.                                     |
|            | `bait_switch`    | The hook promises what the media or link doesn't deliver.                                                                                                   |
|            | `bait_question`  | Polls or questions built to provoke, not ask: "who's hotter", "is $100k a good salary?", loaded hypotheticals.                                            |
|            | `vague`          | Vague-posting: "big", "it's happening", "this is insane", with nothing to go on.                                                                            |
| Ragebait   | `ragebait`       | Built to make people angry or fight: inflammatory generalizations, mocking a group, culture-war set-ups, "wholesome" stories engineered to start a fight. |
| AI slop    | `ai_media`       | AI-made or AI-altered images or video, passed off as real or posted as filler.                                                                             |
|            | `ai_text`        | LLM-written filler: formulaic hooks, listicles, "Here's why 🧵", "Let that sink in", generic insight.                                                     |
| Misleading | `fake_quote`     | Words put in a real person's mouth: made-up quotes, quote cards, captions saying someone "said" or "admitted" what the media doesn't show.               |
|            | `miscaptioned`   | The caption misdescribes the media: old or unrelated footage as new, wrong place or event, a clip framed to mean what it doesn't.                         |
|            | `hoax`           | Made-up news: death and injury hoaxes, fake breaking news, invented events or stories told as real.                                                       |
| Recycled   | `recycled`       | Others' clips, memes or screenshots reposted as one's own; aggregator and compilation accounts farming views.                                             |
| Fakes      | `impersonator`   | Poses as a real person or brand.                                                                                                                            |
|            | `parody`         | Parody accounts posing as a real person or organization, labeled or obvious. Declared fan accounts are not parody.                                         |
|            | `bot`            | Automated, spam or fake accounts: reply bots, sockpuppets, accounts that only post junk.                                                                   |
| NSFW       | `nsfw`           | Sexual content, porn clips, sexual storytelling for clicks.                                                                                                 |
|            | `adult_promo`    | OnlyFans or Fansly promotion, "link in bio", sex-bot accounts.                                                                                              |

## Rules

- **Judge what the reader sees.** A quote post shows the quoted post too. If the quote adds
  nothing ("What", "lol", an emoji) to a junk post, it's junk of the same kind. If it questions,
  corrects or mocks the junk, it's judged on its own.
- **Real things stay fine.** News that says what happened (even with BREAKING), strong opinions
  argued in good faith, criticism, jokes and memes from real people, makers announcing what they
  built, fans reacting, artists sharing work.
- **The account is evidence.** A tiny or new account with a huge view count, a bio full of
  links, a handle built from a trend, or a history of the same kind of post all count. Say
  `account` in `evidence` when it tipped the call.
- **A community note is evidence, not a verdict.** A note that shows a post is false or out of
  context makes it `misleading`; a note that only adds context changes nothing.
- **Don't judge truth you can't check.** A claim the label-maker hasn't heard of is not a hoax
  by itself; the tells are the framing, the account, the media not matching, or a note.
- **When unsure, say `unsure`.** A wrong confident label poisons the eval; `unsure` posts are
  left out of the numbers.
