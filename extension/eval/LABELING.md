# Labeling posts

Labels answer one question: **would someone who is sick of junk want this gone from their For You feed?** They are never
the filter's opinion: the eval measures the filter against them. Real posts and their labels live in `eval/data/`, which
git ignores.

## How a post gets its label

1. Two labelers judge it separately, from what X shows: the text, the pictures, three frames of a video, the account and
   the numbers. Neither sees the other's answer, or the filter's.
2. Where they agree on the verdict, that's the label. Where they don't, a third look decides, and calls it `borderline` or
   `unsure` when both had a point.
3. The reader's own blind verdicts (`mise run review`, which shows no one else's) beat both once two rounds have judged
   the post: the same answer twice is the label, and two different answers make it `borderline`. One round alone changes
   no label, because on hard posts the reader's line moves too. It's reported beside the labels instead.

"Not for me" isn't junk. A post the reader would scroll past because of its topic is `fine`, marked `notForMe`.

## Where a label goes

`eval/data/labels/<split>/<sample>.jsonl`. The split is `dev` (tune on it) or `test` (never tune on it), and all of an
author's posts are in one. The sample is how the posts were picked: `feed` and `replies` are every stranger's post in
the order X served them, so they give real rates; `mined` posts were searched for, so they don't.

```json
{"id": "2130973972237840506", "verdict": "junk", "cats": ["hoax", "clickbait"],
 "evidence": ["text", "account"], "why": "Death hoax cut off mid-sentence, tiny account, 1M views", "by": "claude"}
```

- `verdict`: `junk` (clearly a kind below; hide it), `borderline` (has the trait mildly, or sensible people would
  disagree), `fine`, or `unsure` (can't tell without more context; left out of the numbers).
- `cats`: 1 to 3 ids from below, the main one first. Empty when `fine`.
- `evidence`: what it took to tell: `text`, `image`, `video`, `account`, `link`, `note`, `quote`, `parent`.

## Categories

| Group      | id               | What it is                                                                                                                                                  |
| ---------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ads        | `sponsored`      | Paid promotion, disclosed or not: brand deals, placements, posts that read as paid for.                                                                    |
|            | `affiliate`      | Affiliate or referral links, discount codes, product pushing for a cut.                                                                                    |
| Grifts     | `crypto`         | Coin, token or memecoin shilling, contract addresses, airdrops, "100x", pump calls, paid signals.                                                          |
|            | `guru`           | Selling courses, coaching, newsletters or groups; "comment X and I'll DM you"; hustle flexing as a funnel.                                                 |
|            | `giveaway`       | "RT + follow to win", cash giveaways, follow trains.                                                                                                        |
|            | `scam`           | Phishing, fake support, wallet drainers, too-good-to-be-true offers.                                                                                       |
| Gambling   | `gambling`       | Sportsbooks, casinos and prediction markets: odds placements, betting picks, casino overlays, Polymarket or Kalshi posts dressed as news. `junk` when the post itself promotes it, or the account is a betting brand's own. A sponsor in the bio alone doesn't count: judge the post on its own. |
| Bait       | `engagement_bait`| Asks for engagement: like/RT if, "follow for more", "tag someone", "agree?", "wrong answers only".                                                         |
|            | `reply_farm`     | A reply that exists to be seen or to sell: praise or a summary that would fit under any post, the same emoji everywhere, off-topic self-promotion.            |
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
|            | `other`          | Junk that none of these describe. Say what it is in `why`: enough of one sort means a kind is missing.                                                      |

## Rules

- **Never the topic.** Politics, sports, crypto, gambling news, religion and war are not junk, and neither is a view you
  dislike or a language you don't read. A political post is junk when it's ragebait; a sports post is junk when it sells
  a bet. Ask: would this still annoy someone who likes the topic and agrees with it?
- **Judge what the reader sees.** A quote post shows the quoted post too. If the quote adds nothing ("What", "lol", an
  emoji) to a junk post, it's junk of the same kind. If it questions, corrects or mocks the junk, judge it on its own.
- **Real things stay fine.** News that says what happened (even with BREAKING), opinions argued in good faith, sharp
  criticism, jokes and memes from real people, makers announcing what they built, fans reacting, artists sharing work,
  a dull or badly written post. Low value isn't junk: someone has to be working the reader.
- **Replies are conversation.** Short, blunt, rude or off-hand replies are fine: "lol true", "this", an emoji from a
  person talking to someone. A reply is junk when it's there to be seen or to sell: praise or a summary that would fit
  under any post, an AI-sounding restatement of the parent, a plug, a link, a come-on, or the same line from a bot.
- **The account is evidence.** A tiny or new account with a huge view count, a bio full of links, a handle built from a
  trend, hundreds of posts a day. It tips a close call; it doesn't make an ordinary post junk.
- **A community note is evidence, not a verdict.** A note that shows a post is false or out of context makes it
  misleading; a note that only adds context changes nothing.
- **Don't judge truth you can't check.** A claim you haven't heard of is not a hoax: the tells are the framing, the
  account, the media not matching, or a note.
- **When unsure, say `unsure`.** A confident wrong label poisons the eval.

## Close calls, settled

- **Someone else's clip.** `junk` when the account lives off other people's clips (an aggregator, clip page or meme farm,
  by its name, bio or volume) or retells the clip in the third person for views, credited or not. `borderline` when a fan
  page or a person posts it with nothing of their own. `fine` when they add a real reaction, or it's a reporter, outlet,
  team or league covering its own beat.
- **A company about itself.** News, launches, hiring and updates are `fine`. A bare slogan or ad copy is `borderline`
  `sponsored`. Someone paid to say it is `junk`.
- **A betting brand's own account** is `junk` `gambling` whatever the post says: it's there to bring in bettors. A fan who
  quotes its odds with a real opinion is `fine`, or `borderline` if the odds are the point.
- **Satire** is `fine` when a reader would see it's a joke. It's `junk` `hoax` when only the bio says so.
- **An account posing as** a real person or organization is `junk` `parody` when the post is in character, funny or not:
  it's a kind some readers want gone. The same account posting as itself, or a fan account X labels parody, is `fine`.
- **A quote with no source** is `borderline` `fake_quote`, unless something shows it's made up. A known outlet or beat
  reporter quoting someone is `fine`.
- **One line of praise** ("So good!", "Thank you for sharing") is `fine` from someone with an ordinary account, and
  `junk` `reply_farm` from one that lives off replies or sells something.
- **A real vote** ("1 RT = 1 vote" from a team or league) is `borderline` `engagement_bait`.
- **Useful bots** (Grok answering, a news feed, a bot someone called) are `fine`.
- **A recap that could be about anything**, with a tidy summary and a closing question over somebody's clip, is `junk`:
  `ai_text`, then `recycled`.
- **A political jab** is `fine` when it's about what someone did or said, and `ragebait` when it's contempt for everyone on
  a side.
