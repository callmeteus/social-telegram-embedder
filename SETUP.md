<div align="center">

# Social Telegram Embedder — Setup

Installation, Telegram configuration and troubleshooting.

[Back to README](./README.md)

</div>

---

## Install the extension

### From a release (recommended)

1. Open the [latest GitHub Release](https://github.com/callmeteus/social-telegram-embedder/releases/latest).
2. Download `social-telegram-embedder-vX.Y.Z.zip` (Chrome) or `social-telegram-embedder-vX.Y.Z-firefox.xpi` (Firefox).
3. Unzip the Chrome archive. The folder must contain `manifest.json`, `background.js`, `content.js` and the other extension files at its top level.

Chrome / Chromium:

1. Open `chrome://extensions`.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the unzipped folder.

Firefox 140+:

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and select `manifest.json` inside the extracted Firefox package, or install the `.xpi` when Firefox allows it.

### Verify the checksum (optional)

```bash
sha256sum -c social-telegram-embedder-vX.Y.Z.zip.sha256
```

On Windows (PowerShell):

```powershell
Get-FileHash .\social-telegram-embedder-vX.Y.Z.zip -Algorithm SHA256
```

Compare the hash with the contents of the `.sha256` file from the release.

### Development builds

```bash
yarn install
yarn build        # dist/ for Chrome
yarn build:firefox # dist-firefox/ for Firefox
```

Load `dist/` with **Load unpacked** in Chrome. Load `dist-firefox/manifest.json` with **Load Temporary Add-on** in Firefox. See [Development](./README.md#development) for build, test and reload commands.

---

## Telegram bot setup

You need a Telegram bot with permission to post in your destination channels.

| Step | Action |
|------|--------|
| 1 | Talk to [@BotFather](https://t.me/BotFather) and run `/newbot` |
| 2 | Copy the bot token into the extension options |
| 3 | Add the bot to your channel as an **administrator** |
| 4 | Grant **Post Messages** permission |
| 5 | Use `@yourchannel` for public channels or `-100...` for private ones |

### Configure the extension

1. Open the extension popup and choose **Options** (or right-click the extension icon and select **Options**).
2. Paste the bot token from [@BotFather](https://t.me/BotFather).
3. Click **Validate token**.
4. Add destinations:
   - Click **Discover channels** to detect channels from your bot updates, or
   - Add them manually with a friendly name and the `@channel` username or `-100...` chat ID.
5. Click **Save settings**.
6. Use **Test channel** on each destination to confirm posting works.

### Channel discovery notes

Telegram has no API that lists all channels a bot can access. **Discover channels** reads `getUpdates` events (bot added to channel, posts, and so on). If a channel is missing:

1. Add the bot as a channel admin.
2. Post any message in the channel.
3. Click **Discover channels** again.

A bot with an active **webhook** must remove it (`deleteWebhook`) before discovery works from the extension.

---

## Telegram account mode

Account mode logs the extension in as **your own Telegram user**, so you can send a post to any contact, group or channel you can write in without adding a bot anywhere. It is send-only: the extension never reads, replies to or archives your messages.

### Create your app keys

Telegram requires every app that logs in as a user to use its own `api_id` and `api_hash`. The extension ships none; create yours once:

1. Open [my.telegram.org/apps](https://my.telegram.org/apps) and log in with your phone number.
2. Choose **API development tools**.
3. Create an app (any name and short name work).
4. Copy **App api_id** and **App api_hash** into the **Your Telegram account** card in the extension options and click **Save keys**.

Treat the `api_hash` like a password: do not share it, paste it in issues, or commit it.

### Connect

1. Click **Show QR code**.
2. On your phone open Telegram, then **Settings**, **Devices**, **Link Desktop Device**, and scan the code.
3. If your account has two-step verification, type the password (the hint is shown).

Prefer a code? Click **Use phone number instead**, enter the number with the country code, and type the code Telegram sends you.

### Sending with an account

The destination picker opens with a search bar and sections such as **Pinned**, **Recent**, **Bot channels** and **Your Telegram**. Your account chats load live, avatars are cached locally, and the last cached list is shown immediately before refreshing. Typing filters instantly; after a short pause the extension also searches Telegram for chats and `@usernames` not loaded yet.

- Click or press Enter to select a destination.
- Press Space, Ctrl+click (Cmd+click on macOS) or tick the circle to select several, then **Send to N** (up to 10 per send).
- Media is downloaded once and reused for every destination. The toast shows progress per destination and a summary if any failed.

### Privacy and account safety

- The login session lives only in this browser profile (IndexedDB) and never syncs to other devices. App keys are stored on this device only (`chrome.storage.local`).
- **Disconnect** in the options ends the session on Telegram's side and deletes local session data. You can also end it from Telegram under **Settings**, **Devices**.
- Sends are always started by you. Several destinations are sent one after another with a pause between account sends; if Telegram asks to slow down, remaining account sends are skipped and the wait time is shown. Avoid using this to mass-message people: Telegram can limit accounts that look automated.
- Bot tokens stay in `chrome.storage.sync` in your own browser profile. Do not commit tokens to git or publish them in issue trackers.
- Screenshots of the options page can expose tokens or account keys; do not share them publicly.
- Only the extension's own pages can drive the login flow.

### Bot mode and account mode together

Both modes can be active. Bot channels keep working as before and appear under **Bot channels**; account chats appear under **Your Telegram**. With an account connected, bot setup is optional.

---

## Troubleshooting

| Symptom | What to try |
|---------|-------------|
| Bot cannot post | Confirm the bot is a channel admin with **Post Messages** permission |
| Channel not found by discovery | Post in the channel, then click **Discover channels** again |
| Media missing in Telegram | Retry; the extension falls back to direct upload if fetching a media URL fails |
| Send button not visible on posts | Reload the extension; site DOM changes may require an extension update |
| Invalid token | Re-copy the token from [@BotFather](https://t.me/BotFather) |
| Link-only message | The post may be private or the public API unavailable; the link-only fallback is used |
| Private post warning | The X account in this browser could not read the post, so FixupX/VxTwitter was used as fallback |
| "Telegram rejected these app keys" | Re-copy `api_id` and `api_hash` from [my.telegram.org](https://my.telegram.org/apps); use keys from an app you created |
| Account chats missing in the picker | Chats where you cannot post (for example channels where you are not an admin) are hidden on purpose |
| "Your Telegram session ended" | The session was ended from another device; connect again in the options |
| "Telegram asked to wait" | Rate limit; wait the time shown before sending from the account again |

---

## Localization

The extension uses Chrome's built-in i18n (`chrome.i18n`) with automatic locale detection from the browser language.

| Locale folder | Language |
|---------------|----------|
| `_locales/en/` | English (default) |
| `_locales/pt_BR/` | Brazilian Portuguese |

All user-facing copy (options page, toasts, progress messages and errors) comes from `_locales/*/messages.json`. To add a language, create a new folder under `_locales/` following [Chrome's locale rules](https://developer.chrome.com/docs/extensions/reference/api/i18n).

---

## Releasing (maintainers)

Version lives in [`manifest.json`](./manifest.json). CI runs in Forgejo Actions and releases are published to GitHub Releases.

```bash
# 1. Bump version in manifest.json
# 2. Commit and push
git tag vX.Y.Z
git push origin vX.Y.Z
```

The Forgejo mirror syncs from GitHub. The [Release workflow](./.forgejo/workflows/release.yml) runs typecheck and tests, builds the extension, creates the zip and SHA256 checksum, and publishes a GitHub Release. You can also dispatch the workflow manually from the Forgejo **Actions** tab and pass the tag; the workflow refuses a tag that does not match `manifest.json`.
