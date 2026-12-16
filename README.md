# Slop Goblin

[![CI](https://github.com/joeychilson/slopgoblin/actions/workflows/ci.yml/badge.svg)](https://github.com/joeychilson/slopgoblin/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A Chrome extension that hides AI slop, ragebait, clickbait, grifts, ads and other junk from your X feed.

Google's Gemini judges each post you scroll past, with your own API key. A hidden post folds into a slim bar that says
why, and several in a row share one: click it to read the post anyway, let it through, or always show its author. Your
own posts and people you follow are never judged.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/screenshots/popup-dark.png">
  <img src=".github/screenshots/popup-light.png" width="360" alt="Slop Goblin's popup: the posts it hid lately, each with its reason, such as Ragebait or Crypto shilling, and the strictness set to Balanced">
</picture>

## Install

Requires Chrome 125 or later. Add it from the
[Chrome Web Store](https://chromewebstore.google.com/detail/slop-goblin/chfckcjkfehffpammliepgeehalndggk), click the
goblin in the toolbar, and paste a key from [Google AI Studio](https://aistudio.google.com/apikey). A free key works; a
paid one costs about 21¢ per 1,000 posts.

## How well it works

Measured on 498 posts from a real feed that the filter was never tuned on, leaving out 56 that could go either way. Two
AI models labeled them separately and a third settled their splits, by rules drawn from a person's own verdicts:

| Strictness | Real posts hidden | Junk caught |
| ---------- | ----------------- | ----------- |
| Relaxed    | 1 in 100          | 69%         |
| Balanced   | 4 in 100          | 81%         |
| Strict     | 10 in 100         | 91%         |

Junk is rarer in the replies under a post, so a reply needs stronger proof. On 487 replies, Balanced hid 4 in 100 real
ones and 17 of the 21 that were junk.

## Privacy

Posts go only to Google, with your key. There's no server, account or telemetry. [PRIVACY.md](PRIVACY.md) lists
exactly what's sent and what's kept.

## Building

Needs [mise](https://mise.jdx.dev). The extension is in `extension/`; run these from there.

```
mise run verify     # type check and tests, in a few seconds
mise run build      # dist/, for Load unpacked on chrome://extensions
mise run eval       # score the filter on labeled posts (GEMINI_API_KEY in .env.local)
mise run release    # build, zip and publish extension-v<version> on GitHub; prints the zip for the Chrome Web Store
```

`site/` is slopgoblin.app: `mise run release` there deploys what's committed to Cloudflare.

## License

[MIT](LICENSE)
