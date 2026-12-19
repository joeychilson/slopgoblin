# Slop Goblin

`extension/` (the Chrome extension) and `site/` (`slopgoblin.app`, static files on Railway) ship independently, with
their own `.mise/` tasks run from inside each folder. Read `extension/AGENTS.md` before changing `extension/`.

## External contracts

- **Privacy policy:** `PRIVACY.md` at the repo root on `main` is linked from the Chrome Web Store listing and
  `slopgoblin.app`. Never move or rename it, and update it (along with Chrome Web Store data-usage disclosures)
  whenever what is sent to Google, stored in the browser, or requested in manifest permissions changes.
- **No real posts in git:** Never commit real users' posts or accounts. Test fixtures, synthetic eval pairs, and
  `site/` demo posts must stay fictional; real X recordings and labels stay in gitignored `extension/eval/data/`.
- **Release tags and versions:** Releases are tagged `extension-v<version>` in this repository, matching `manifest.json`
  in the release zip. The Chrome Web Store only accepts versions strictly higher than the published version.
- **Whole-site deploys:** Deploying `site/` replaces everything served at `slopgoblin.app` (including `_headers` and
  `404.html`), and only committed `site/` files deploy.
- **Unproxied DNS:** `slopgoblin.app` stays on Cloudflare as **DNS only** (unproxied). Railway sends long `s-maxage`
  headers, so proxying through Cloudflare would cache stale site files for up to a year.
