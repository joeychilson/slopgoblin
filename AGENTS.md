# Slop Goblin

Each top-level folder is one thing that ships, with its own `.mise/` tasks (run them from inside the folder). Folders
share no code.

- `extension/`: the Chrome extension. Read `extension/AGENTS.md` before changing it.
- `site/`: slopgoblin.app, static files on Railway.

## Contracts

- `PRIVACY.md` on `main` is the privacy policy the Chrome Web Store listing links to. Never move it, and keep it true:
  change it with anything sent to Google, anything stored, or a permission.
- The site's demo redraws the extension's popup and feed bar by hand, with its cuts, wording and group colors. When
  any of those change in `extension/`, change `site/public/index.html` to match.
- Releases are tagged `extension-v<version>` in one GitHub repository, the version in the zip's manifest. The Chrome
  Web Store only takes a version above the one it has.
- No real person's post goes in git. The site's posts and the tests' accounts are made up, and the eval's real posts
  stay in gitignored folders.
- A deploy of `site/` replaces everything slopgoblin.app serves, and only a committed `site/` deploys.
- DNS stays on Cloudflare, and the slopgoblin.app record is DNS only: proxied, Cloudflare would keep old files for a year,
  because Railway sends `s-maxage`.
