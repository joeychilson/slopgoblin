# Labeling posts

Labels answer one question: **would someone who is sick of junk want this gone from their For You feed?** They are never
the filter's opinion: the eval measures the filter against them. Real posts and their labels live in `eval/data/`, which
git ignores.

## The test: did the author bring anything?

Junk is thoughtless. A genuine post has something of its author's in it: an opinion, a reason, analysis, a joke of their
own, something they know or saw, news they're reporting, or their own work and life. It can be short, rude, wrong or about
anything. Topic never decides it, and neither does the clip: the same video is junk in one post and fine in the next.

| The same video of a goalkeeper's mistake, posted with | Verdict |
| --- | --- |
| "Goalkeeper drops the ball and the striker taps it in 😭" (says what the video shows) | `junk` `recycled` |
| "Coach: 'We have to be better than that. That's on me.'" (pulls a quote from the clip) | `junk` `recycled` |
| "This is crazy 😭", "Wow", or nothing at all | `borderline`, or `junk` from an account that lives off clips |
| "He's done this three times since they changed how he sets his feet" | `fine` |
| "That's my son. He cried the whole way home" | `fine` |

So for a post built on someone else's clip, picture or words, cover that up and read what's left. If it only describes,
labels, quotes or repeats what was covered, nobody's thought is in it: it's spam, even when it's tidy and true. Pulling the
best lines out of a podcast, interview, stream or speech is the same thing. A quote is `fine` from whoever got it (the
reporter in the room, the outlet whose interview it is) or with a thought attached. The author's own video with a plain description is `fine`:
the video is what they brought.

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

- **Someone else's clip.** The test above decides it, whoever posts it and however wholesome it is. An aggregator, clip
  page, meme farm, fan page, archive or "on this day" account gets no benefit of the doubt, but one that adds a real
  thought is `fine`. A reporter or outlet is `fine` when the post tells you news, and `junk` when it only narrates a clip.
- **A club or league with its own match footage** is `fine` with news in it (a result, a record, a signing) or a joke, and
  `borderline` `recycled` when it only narrates or cheers the clip: the footage is theirs, but the post brings nothing
  else. The reader hasn't settled this one.
- **News pages.** Passing on a fact the reader would want to know is `fine`, even with a 🚨 and no reporting of its own:
  the fact is what it brings. Lifted quotes, clips and "X says Y" lines that aren't news are `junk` `recycled`. So is an
  account that clips shows or speeches and types out a line from each, unless that line is itself the news.
- **A reporter quoting someone else's show** is `borderline`: it's their beat, but not their interview.
- **A bare reaction to an ordinary post** ("WHAT?!", "concerning", "😂😂") is `borderline` `vague` when it's empty, and
  `fine` when it takes a side, makes a joke or could only be about that post.
- **A bare line over bait.** Quoting bait or junk with a few words that add nothing passes it along, so it's `junk` of the
  same kind. It's `fine` when the line is a real thought of its own, or mocks, answers or corrects what it quotes.
  Over a clip that's only recycled, an ordinary person's bare line is `borderline`, as in the table.
- **The same line again.** A slogan, chant, hashtag or stock joke that gets posted over and over, with nothing added ("Pineapple
  belongs on pizza"), is `junk` `engagement_bait`, whatever the topic and whichever side: it's pointless to read twice. The same
  opinion with a reason or a thought of its own is `fine`, and so is a short line that's the author's own.
- **An ad dressed as a finding.** A list, study or chart whose point is the author's own product is `junk` `sponsored`.
  A maker plainly launching their thing is `fine`.
- **A company about itself.** News, launches, hiring and updates are `fine`. A bare slogan or ad copy is `borderline`
  `sponsored`. Someone paid to say it is `junk`.
- **A betting brand's own account** is `junk` `gambling` whatever the post says: it's there to bring in bettors. A fan who
  quotes its odds with a real opinion is `fine`, or `borderline` if the odds are the point.
- **AI pictures and clips, openly labeled.** The label doesn't change much: a set of AI images, a "what if" remake or a
  prompt demo posted as the content is `junk` `ai_media`. It's `borderline` when the author is testing a tool and says
  what they found, and `fine` when it's part of something they built or the post is about the tool.
- **Miracle cures.** "This cures cancer and they hide it", cleanses and bleach are `junk`: `scam` from someone selling the
  product or protocol, `hoax` from anyone else.
- **Asking for money.** A person's fundraiser for themselves or someone they know is `borderline` `other`. It's `junk`
  when it's pasted under a post it has nothing to do with.
- **Trading signals and funded accounts**, for gold, forex or stocks, are `guru` when they lead to a group or course, and
  `crypto` when it's coins. A personal discount code for one is `affiliate`. All are `junk`.
- **View rings.** A small account with a bland line or an unrelated clip, quoting another like it, with hundreds of
  thousands of views and a handful of likes, is `junk` `bot`. The numbers are the evidence.
- **Satire** is `fine` when a reader would see it's a joke. It's `junk` `hoax` when only the bio says so.
- **An account posing as** a real person or organization is `junk` `parody` when the post is in character, funny or not:
  it's a kind some readers want gone. The same account posting as itself, or a fan account X labels parody, is `fine`.
- **A quote with no source** is `borderline` `fake_quote`, unless something shows it's made up. A beat reporter or outlet
  quoting someone they cover is `fine`; a page lifting quotes from other people's shows is `junk` `recycled`.
- **One line of praise** ("So good!", "Thank you for sharing") is `fine` from someone with an ordinary account, and
  `junk` `reply_farm` from one that lives off replies or sells something.
- **A business under somebody else's post.** Its praise, slogan, logo, stock meme or small talk is `junk` `reply_farm`:
  it's there to be seen. A joke that only works under that post is `borderline`, and it's `fine` when it answers a
  question, helps, or is being talked to. A betting brand is `junk` `gambling`, as everywhere.
- **Offering your work, or your own link, in a reply** is `fine` when the post asked for it. When it didn't, it's `junk`
  `reply_farm`, or `borderline` if it's on the subject and the words say something without the link.
- **A fan's cheer** ("The goat 🐐" under the player's own post) is praise, so it's `fine` from an ordinary account. It's
  `borderline` `reply_farm` from one that posts more than about 100 times a day.
- **Authors answering their own repliers** are `fine`, even in polished lines. `borderline` `ai_text` when the line only
  hands the person's words back to them.
- **An AI picture as a reply** is `fine` when it makes a joke about the post, and `borderline` `ai_media` when it's only
  decoration. Chatbot text pasted in with credit is `borderline` `ai_text`.
- **Cruelty to one person**, gloating over a death included, is `fine` when there's a point in it, and `borderline`
  `ragebait` when it's only name-calling or a pasted meme. Contempt for a race, sex or religion is `junk`, aimed at one
  person or not.
- **Jokes about bait** ("repost if you hate repost bait") are `fine`.
- **A real vote** ("1 RT = 1 vote") is `junk` `engagement_bait`, even from a team or league.
- **Useful bots** (Grok answering, a news feed, a bot someone called) are `fine`.
- **A recap that could be about anything**, with a tidy summary and a closing question over somebody's clip, is `junk`:
  `ai_text`, then `recycled`.
- **Politics.** News, arguments and criticism with something in them are `fine`, however blunt. `junk` `ragebait` is contempt
  for everyone on a side, a rant that only lists enemies, or a clip of an opponent with a caption made to set people off.
