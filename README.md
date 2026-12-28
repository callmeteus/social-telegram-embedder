<div align="center">

# Social Telegram Embedder

> Send social posts to Telegram as native media with one click — X/Twitter, Facebook, Instagram, TikTok, Bluesky, e621 and FurAffinity.

[github.com/callmeteus/social-telegram-embedder](https://github.com/callmeteus/social-telegram-embedder)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![Chrome Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4.svg)](#)
[![Firefox 140+](https://img.shields.io/badge/Firefox-140%2B-FF7139.svg)](#)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933.svg)](#)
[![TypeScript](https://img.shields.io/badge/TypeScript-blue.svg)](#)

[**Setup guide**](./SETUP.md) · [Download](https://github.com/callmeteus/social-telegram-embedder/releases/latest) · [Features](#features) · [Development](#development)

</div>

---

**Social Telegram Embedder** is a Chrome/Firefox extension that adds a send button to social posts. Click it, pick where the post should go, and the post arrives in Telegram with its real photos, videos, GIFs and caption — instead of a broken link preview.

## Supported platforms

| Platform | What is sent |
|----------|--------------|
| **X / Twitter** | Text, photos, videos and GIFs. Uses the signed-in x.com session first (so private posts you can see work), falling back to FxTwitter/VxTwitter when needed, with an extra warning if a private post had to use the fallback. |
| **Facebook** | Post text and media from page snapshots, including reels. |
| **Instagram** | Post and reel text, photos and videos from the page snapshot. |
| **TikTok** | Video and caption from the page snapshot. |
| **Bluesky** | Post text, author attribution, photos and video thumbnails from the page snapshot, with the public AppView API as fallback. |
| **e621 / e926** | Artwork and caption through the public JSON API. |
| **FurAffinity** | Submission artwork, animation and title/artist caption, with a link-only fallback. |

## Features

- **One-click send** from the post action bar, plus **history review** on X: choose a channel once, then answer Yes or No for each post while the timeline scrolls itself.
- **Searchable destination picker** with pinned destinations, recents, bot channels, live Telegram chats and cached avatars. The last cached list opens instantly, then refreshes in the background.
- **Bot and account destinations** — post through bot channels or your own Telegram account chats.
- **Send to several destinations at once** — up to 10 per click, across bot channels and account chats, downloading media once and reusing it.
- **Rich media** — photos in albums, videos as video files, GIFs as animations, and caption editing with bold, spoiler toggle and caption-above-media.
- **Image chooser** for multi-image posts: send all images or one, or hold Ctrl/Cmd and click to pick several at once with checkmarks and a selection counter.
- **Upload fallback** — if Telegram cannot fetch a media URL, the extension downloads and uploads the bytes itself.
- **Native notifications** when a send finishes after the tab is closed.
- **Local-first credentials** — bot token in browser sync storage; Telegram account session and app keys stay on this device.
- **English and Brazilian Portuguese** UI with automatic locale detection.

## Install and use

1. **Install and configure the extension** — see [SETUP.md](./SETUP.md).
2. Open a supported post.
3. Click the paper-plane button in the post action bar.
4. Choose one or more destinations in the picker and confirm.
5. Watch the progress toast: the picker morphs into it, then it shows the result.

On X, a post with several images first asks whether to send all or one; hold Ctrl/Cmd to select any combination. On X timelines, the **Review history** button walks through your history asking Yes/No per post and unbookmarking posts as you go.

---

## How it works

```text
Post on X / Facebook / Instagram / TikTok / Bluesky / e621 / FurAffinity
                      |
                      v
        Click the paper-plane send button
                      |
                      v
         Pick one or more Telegram destinations
                      |
                      v
    Extension resolves the post and its media
                      |
                      v
   Telegram receives native media + caption with source link
```

For X/Twitter, resolution works in two layers: when the browser has a signed-in x.com session, the extension calls the logged-in X API first to read the post, author and media (including private accounts you follow), then falls back to the public FxTwitter and VxTwitter APIs. For the other platforms the post is captured from the page or the platform's public API.

Each caption includes the post text when available and the canonical source link so readers can open the original post. Sending supports both the [Telegram Bot API](https://core.telegram.org/bots/api) and a logged-in Telegram user session (mtcute).

---

## Security

- Bot tokens live in `chrome.storage.sync` in your browser profile only.
- Telegram account sessions live in this browser profile's IndexedDB; app keys stay in `chrome.storage.local` on this device.
- Sends are always manually started; no background scraping or auto-posting.
- Do not commit tokens or app keys to git, and avoid sharing screenshots of the options page.

---

## Development

### Requirements

- Node.js 20+
- Yarn (with `nodeLinker: node-modules`)
- Google Chrome or Chromium, and/or Firefox 140+

### Scripts

```bash
git clone https://github.com/callmeteus/social-telegram-embedder.git
cd social-telegram-embedder

yarn install
yarn typecheck
yarn test
yarn build                # dist/ (Chrome)
yarn build:firefox        # dist-firefox/ (Firefox)
yarn package:zip          # release/social-telegram-embedder-vX.Y.Z.zip
yarn package:firefox      # release/social-telegram-embedder-vX.Y.Z-firefox.xpi
yarn dev                  # rebuild on save and auto-reload the unpacked extension
```

Manual reload: press `Ctrl+Shift+U` inside the extension, run `node scripts/build.mjs` then `powershell -ExecutionPolicy Bypass -File scripts/reload-chrome-extension.ps1`, or use the reload button on `chrome://extensions`.

Firefox smoke test:

```bash
yarn build:firefox
node scripts/smoke-firefox.mjs
```

### Project layout

| Path | Role |
|------|------|
| `src/core/` | Types, storage, Telegram clients, network and i18n helpers |
| `src/platforms/` | Platform registry and adapters: `x/`, `facebook/`, `instagram/`, `tiktok/`, `bsky/`, `e621/`, `furaffinity/` |
| `src/content/` | Content script orchestrator and shared UI (picker, media chooser, toasts) |
| `src/background/` | Service worker, send handlers and Telegram account session |
| `src/options/` | Settings page |
| `_locales/` | Message catalogs (`en`, `pt_BR`) |
| `manifest.json` | Extension manifest and version source of truth |

Extension APIs go through `src/core/extension/BrowserApi.ts`, which resolves `browser.*` on Firefox and `chrome.*` on Chrome at call time. To add a new social network, create `src/platforms/<id>/`, implement `SocialPlatform`, and register it in `src/platforms/registry.ts`.

See [SETUP.md](./SETUP.md) for installation, configuration, troubleshooting and release steps.

---

## Credits

- [FxEmbed / FixupX](https://docs.fxembed.com/) for tweet metadata and media URLs
- [Telegram Bot API](https://core.telegram.org/bots/api) for channel posting

## License

[MIT](./LICENSE)
