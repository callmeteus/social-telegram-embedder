# Design

## Surfaces

- Toolbar popup (`src/popup/`): Operate mode. A compact, distinct card that reports whether the extension is active on the current tab (active, setup needed, or unsupported), highlights the matching site chip (X, Facebook, e621 or FurAffinity), and has one primary action to open the full settings in a browser tab. Site detection reads each platform's content-script match list in `src/platforms/site.ts`.
- Options page (`src/options/`): Operate mode. Dark Telegram-night settings UI for choosing and configuring a send path.
- Content picker (`src/content/`): Operate mode overlay on X, Facebook, e621 and FurAffinity. Forum topics are first-class destinations: the user account loads topics of each forum group through mtcute. The main list shows only chats, channels and bots; rows that own topics carry a "N topics" badge and clicking one opens a second "Choose a topic" step (with a Back button) listing "General" plus each topic. The topic step uses the group's avatar and a "Topic" badge. Selected topics tint the parent row and turn its badge light blue with a "n/m" count. The topic view header uses a proper heading and an icon-only back button. Captions show the canonical `x.com` link even though media is still resolved through the proxy. Sending into a topic passes `threadId` on MTProto and `message_thread_id` on the Bot API. Every row has a round avatar (real photo when available, initials otherwise); Telegram rows carry a small Telegram badge at the avatar's bottom-right. The subtitle names the route with a small icon: "Telegram account · Name" (person icon) or "Telegram bot · @bot" (bot icon). Below the route, a badge line mirrors Telegram's chat list: a gray "Pinned in Telegram" badge for chats pinned in the user's own list, then the colored tags of the Telegram folders holding the chat (only folders with a tag color, and only when the account has folder tags on). Folder names are searchable: typing a folder's name lists the chats it holds. Group, channel and bot chats show a small kind icon (people, megaphone, bot) before the title, like Telegram. Separately, every row has a "Pin to top" toggle (visible on hover, on the active row, and always when pinned) that moves it into a "Pinned" section above Recent; pins sync with the config. Pinned rows reorder by click and drag (the row lifts with a shadow, the others slide aside; a press that barely moves is still a plain click) or with Alt+Up/Down on the active row. Recent rows look like any other row (no border). Clicking a row or pressing Enter only toggles its check circle; Ctrl+Enter (Cmd+Enter on Mac) sends the selection, or the active row when nothing is selected, and the footer says so. The confirm button ("Send (N)") stays disabled while nothing is selected. Sending is the picker's one authored motion: the panel flies into the "sending" toast in the bottom-right corner and cross-fades into it while the backdrop fades out (about 0.5 s, exponential ease-out); with reduced motion it only fades. The chat list is shown instantly from a device-local cache, saved after every loaded page so a picker closed mid-load still leaves one, and reordered once when the fresh list finishes loading. Chats from every connected account and every bot's destinations share one merged list; the connection name only counts for search when the user has two or more connections of the same kind.

## Visual world

Telegram-night settings: deep navy ground (`#0e1621`), raised charcoal cards (`#17212b` / `#1e2a36`), cyan accent (`#2aabee`), system UI sans. Restrained color: accent for primary actions and path icons only. Filled buttons use the deeper `--x2tg-accent-fill` (`#1878b8`) so white labels pass AA; the brighter `#2aabee` stays for icons, links and progress.

## Type

- Page title ~1.5rem / 700
- Wizard title ~1.125rem / 650
- Card titles ~1.0625rem / 650
- Body / path descriptions 0.8125–0.875rem secondary

## Setup wizard

First-run shows a single chooser (account vs bot) with no Back button, since there is nothing to go back to. The same chooser opens from the list's "Add" button, then with a Back button. Picking a path opens that new connection's detail screen.

## Send channels

After setup, the options page is a "Send channels" list of connections: any number of bots and Telegram accounts. Each row is a flat divided button with a tinted route icon (bot or person), the connection name, a one-line summary ("Bot · N destinations" or "Telegram account") and a trailing chevron. "Add" sits beside the list title.

Clicking a row drills in: the detail screen replaces the list, with a Back button in its header (browser back works too, and the URL hash keeps the screen on reload). The bot detail holds the token, its Telegram chats as "destinations" in flat divided rows, and a "Remove bot" danger zone; edits use the bottom save dock. Each destination has an optional topic id, accepted as a number or a link copied from a Telegram topic; when set, every Bot API send includes `message_thread_id` so posts land in that forum topic instead of the group's general chat. "Find destinations" also picks up topics seen in bot updates and labels them "Group · Topic". The picker marks topic destinations with a small "Topic" badge. The account detail holds login and logout. Leaving a screen with unsaved changes asks before discarding.

## Spoiler toggle

The destination picker shows a "Hide media with a spoiler" checkbox below the caption editor. Checking it sets `has_spoiler` on Bot API media methods and the MTProto `spoiler` flag on uploaded media, for single photos, videos and animations and for every item of an album. Text-only sends ignore the flag and behave as before.

The toggle hides the media, not the caption text. Picker captions are sanitized to escaped text, `<b>` ranges and line breaks, so a `<spoiler>` entity cannot be authored in the editor. If one reaches the send pipeline from another caller, it stays an independent text spoiler and the media toggle neither strips nor changes it. The two can coexist.

## History review

The "Review history" button sits beside the page title (next to "História" on the history page and beside the timeline title elsewhere) as a small pill in the header row, with a floating top-left fallback when the page has no header to attach to. It only picks the destination: the picker opens with the caption editor hidden, titled "Choose the channel", and its confirm button says "Start" (plus the selected count). Picking one or more channels starts a floating panel in the bottom-left corner with the post being reviewed, its media thumbnails, its text, a "sent / seen" counter and two answers, "No" and "Yes". The mode never asks for a caption: the caption of a normal send is built for each post.

Every post with more than one photo can be sent whole or as a single image: the thumbnails are buttons (one selected turns accent-cyan and sends only that image) and an "All N images" chip returns to the whole set. Videos and GIFs show their poster frame and are always sent through the API, so image splitting is hidden there.

The panel walks the timeline in DOM order. With posts still queued the page stays where it is; the panel only scrolls the page down by half a viewport when nothing is left to review, so X loads more posts, and it stops when several scrolls in a row bring nothing new ("End of history"). Posts inside dialogs and posts already answered are skipped, and the post being reviewed gets a cyan outline. The page only scrolls when the post is not in the band below the top bar, using the measured bar height with a 128px floor (X stacks title and tabs rows) and an instant scroll, and the post is pulled back out if it slips under the bar while loading. Posts answered (yes or no) are hidden from the list in the same tick (and stay hidden when X re-renders them), so the history shrinks as the walk advances. Posts are de-duplicated by URL, and the outline is re-applied if X recycles that node.

Yes sends the post to the chosen channels with the standard generated caption and advances; No only advances. The walk waits for the final result of the send and only concludes the post when Telegram confirms it: a failed send keeps the post on screen with the error, so nothing is ever lost, and a rate limit shows a countdown of the wait Telegram asked for, then retries on its own. Both answers click the post's bookmark button when the post is currently saved, so a concluded post leaves the saved items too; a post that is not saved is never bookmarked. Posts whose DOM cannot describe their media (videos, truncated `+N` grids) are sent without a DOM snapshot so the worker resolves them through the API; posts with every photo in the DOM send the snapshot, limited to the chosen image when one was picked. Closing the panel stops the walk and removes the outline.

## Tokens

CSS custom properties in `OptionsPage.css` (`--x2tg-*`). Send-channel list styles live in `SendChannels.css`; account and setup styles in `TelegramAccountSection.css` and `SetupWizard.css`.
