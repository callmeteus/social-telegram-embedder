# AGENTS.md

## Open an issue before writing code

Before writing or changing any code, open an issue on GitHub in `callmeteus/social-telegram-embedder` (never on the Forgejo mirror), written in English, describing the problem or requested change (what to do, expected behavior, and relevant context). Only start implementing after the issue exists, and mention its number in the final response. This does not apply to questions or requests that do not result in code changes.

When the work is finished (implemented, tested, and released when applicable), automatically close the related GitHub issue with a short comment summarizing the outcome. Never leave completed issues open.

Keep `ROADMAP.md` in sync with GitHub Issues: every roadmap item must have a corresponding GitHub issue, and every GitHub issue must be listed in `ROADMAP.md` with its link and current state.

## Use em-dashes instead of hyphens

Use an em-dash (—) instead of a hyphen (-) as punctuation in prose, comments, documentation, and user-facing copy. Never change hyphens that are part of code, identifiers, kebab-case names, URLs, CSS, CLI flags, or list markers.

## Always build and reinstall the extension when finished

After completing any change, rebuild and reinstall the extension in the first Chrome profile (Default) before considering the task done:

```
node scripts/build.mjs
powershell -ExecutionPolicy Bypass -File scripts/reload-chrome-extension.ps1
```

The build must finish without errors, and the script must confirm the extension reload in Chrome. If any step fails, fix the problem and run it again until it passes.

If Chrome is running with remote debugging enabled on a non-default profile, the script reloads the extension via CDP without opening a window. Otherwise it opens `chrome-extension://<id>/reload.html`, which asks the service worker to close that tab and call `chrome.runtime.reload()` — no `chrome://extensions` UI Automation is used. During `yarn dev`, the extension also reloads itself automatically after each rebuild; `Ctrl+Shift+U` still reloads manually.
