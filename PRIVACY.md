# Privacy policy

_Last updated December 24, 2026_

Slop Goblin is a Chrome extension that hides junk posts from your X feed. It has no server
and collects nothing for its developer: no accounts, analytics or telemetry. To judge posts it
sends them to Google, with an API key you provide. This page says exactly what goes where.

## What's sent to Google

While filtering is on, each post you scroll past on x.com is sent to Google's
[Gemini API](https://ai.google.dev/gemini-api/docs) to be judged, with your API key:

- the post's text, when it was posted, and its view, like, reply, repost and quote counts (along
  with derived ratios such as views-to-followers and replies-to-likes when notable);
- about its author: display name, handle, bio, website, follower, following and post counts (and
  derived posting rate or following-to-follower ratio when notable), how old the account is, and
  its check mark, labels and affiliation as X shows them;
- whether X marks the post as a paid partnership, as AI-generated or as possibly sensitive;
- the handle and text of the post it replies to, if any, and whether that post was answering this
  author;
- the post it quotes, if any: its author's name, handle and the same account details, and its
  text;
- any community note X shows on it or on the post it quotes;
- an X Article's title and preview text, a link card's title, description and domain, or a poll's
  options;
- what media it has (photos, GIFs, author-written image alt text, the length of videos, and who X
  credits a video to), and the addresses of up to three images, which Google fetches from X.

A post is sent once. It's sent again only if the post it replies to or quotes, an X Article, or a
community note, turns up later. These are never sent to be judged: your own posts, posts and reposts
from people you follow, posts from accounts you've marked "Always show", posts you've let through,
and the post a page is about. Neither are ads or a betting brand's own posts: those are hidden or
shown by that alone. Only your home feed, search, Explore, trending, X's pages for sports leagues
and games, and the replies on a post's page are judged. When someone else replies to or quotes a
post that isn't sent, its text and author still go along with their post, as above. Nothing is sent
while filtering is off.

When you add a key, one test request with the word "Hello" checks that it works.

What Google does with what it receives is governed by the
[Gemini API terms](https://ai.google.dev/gemini-api/terms). On the free tier, Google may use
it to improve its products.

## What's kept in your browser

- **Your API key**, in the extension's local storage. It's sent only to Google.
- **Your settings**: whether filtering is on, the strictness, which kinds of junk to hide, and
  the handles you've marked "Always show". They're in Chrome's synced storage, so if you use
  Chrome Sync, Chrome syncs them to your other devices.
- **Posts you let through**: the IDs of the last 1,000, with when, in the extension's local
  storage, so they aren't hidden or sent again.
- **Answers**: for each post judged, its ID, the model's scores and which context it was
  judged with, without its text, so a post isn't sent twice. They're deleted 30 days after the
  post was last seen.
- **The popup's list**: for each post checked since Chrome started that some setting would hide,
  its ID, the author's name, handle and avatar address, its first 600 characters, whether it was in
  a feed or under a post, and the model's scores (or that it's a betting brand's, or one X also
  ran as an ad). Posts X labels as ads aren't in it. It's kept in Chrome's session storage, with when
  you last opened the popup, and cleared when Chrome quits.
- **This month's usage**: how many posts were checked and how many tokens that took.
- **X's theme** (light, dim or dark), so the popup can match it.

To read the posts on the page and whether you follow their authors, a script in X's page copies
the data X loads for its own use and hands it to the extension's script in the same tab, which
also reads the posts X puts in the page itself.
Anything to do with direct messages or chats is never read. That data stays in the tab's memory
until it closes. Only what's listed above is sent or kept.

Removing the extension deletes everything it stored.

## Permissions

- **Access to x.com**: to read the posts on the page and hide the ones you don't want.
- **Access to generativelanguage.googleapis.com**: to send posts to the Gemini API.
- **Storage**: for the settings and data above.

## Contact

Questions go to [GitHub issues](https://github.com/joeychilson/slopgoblin/issues), or to
support@slopgoblin.app. Changes to this policy are made in this file, and its history is public.
