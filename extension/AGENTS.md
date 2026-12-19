# Slop Goblin for Chrome

## External contracts

- **API key isolation:** The user's Gemini API key lives only in `chrome.storage.local.apiKey` (restricted to trusted
  contexts), is never logged or exposed to scripts in `x.com`, and leaves the browser only in the `x-goog-api-key`
  header to `generativelanguage.googleapis.com`.
- **Privacy and never-read boundaries:** Everything sent to Google, stored locally/synced/in-session, or requested in
  `manifest.json` permissions must stay true to `../PRIVACY.md` and Chrome Web Store disclosures. Direct messages and
  chats must never be read, and the user's own posts, followed accounts, "Always show" authors, and let-through posts
  must never be sent or hidden.
- **Non-destructive upgrades:** Existing installs from v0.1 onward rely on seamless Chrome Web Store upgrades without
  losing the API key, settings, let-throughs, or "Always show" handles. Never call `clear()` on any storage area, and
  never remove a legacy key before writing its migrated replacement.
- **Untrusted page boundary:** Scripts on `x.com` can dispatch synthetic events and forge page-to-content messages.
  Act only on trusted clicks (`event.isTrusted`), treat all data from X as untrusted, never execute X's embedded page
  scripts, and keep any `MAIN`-world hook passive (never mutate responses, throw into X's code, or delay requests).

## Operational hazards

- **X serves two different sites at `x.com`:** X serves both its legacy app and its December 2026 rewrite with
  different GraphQL shapes and DOM structure. Automated tests use mocked Chrome and fictional fixtures—verify DOM and
  network changes live on `x.com` across both sites when touching X integration.
- **Keep the held-out eval split clean:** Tune the filter only on `dev` (`mise run eval`). Reserve `--test` for
  confirming a finished change, and keep real recordings and labels inside gitignored `eval/data/`.
- **Invalidate cached answers on filter changes:** Raise `FILTER_VERSION` in `src/filter.ts` whenever the model,
  prompt/questions, or post input changes so existing installs don't reuse answers from older filter versions.
