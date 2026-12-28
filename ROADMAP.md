# Roadmap

> Every roadmap item is tracked as a GitHub issue and every GitHub issue is listed here.
> Add or close issues in [GitHub Issues](https://github.com/callmeteus/social-telegram-embedder/issues) and keep this file in sync.

## Backlog

- [ ] **R-001** Discord destination: send posts to Discord channels through incoming webhooks (provider type already in the config schema) ([#35](https://github.com/callmeteus/social-telegram-embedder/issues/35))
  priority: medium · status: planned
- [ ] **R-019** Facebook destination: publish posts to Facebook using the account(s) already logged in on the same browser (no API keys) ([#36](https://github.com/callmeteus/social-telegram-embedder/issues/36))
  priority: medium · status: planned
- [ ] **R-020** Instagram source: capture feed posts and stories from Instagram and repost them to the other networks ([#37](https://github.com/callmeteus/social-telegram-embedder/issues/37))
  priority: medium · status: planned
- [ ] **R-021** TikTok source: capture posts and stories from TikTok and repost them to the other networks ([#38](https://github.com/callmeteus/social-telegram-embedder/issues/38))
  priority: medium · status: planned
- [ ] **R-022** Instagram destination: publish to the Instagram feed and stories using the account(s) already logged in on the same browser (no API keys) ([#39](https://github.com/callmeteus/social-telegram-embedder/issues/39))
  priority: medium · status: planned

## Done

- [x] [#1](https://github.com/callmeteus/social-telegram-embedder/issues/1) Add E621 as a supported platform
- [x] [#2](https://github.com/callmeteus/social-telegram-embedder/issues/2) Add Firefox support
- [x] [#3](https://github.com/callmeteus/social-telegram-embedder/issues/3) Add Instagram as a supported platform
- [x] [#4](https://github.com/callmeteus/social-telegram-embedder/issues/4) Add FurAffinity as a supported platform
- [x] [#5](https://github.com/callmeteus/social-telegram-embedder/issues/5) Option to hide recent chats, disabled by default
- [x] [#6](https://github.com/callmeteus/social-telegram-embedder/issues/6) Add a search bar inside the topic picker
- [x] [#7](https://github.com/callmeteus/social-telegram-embedder/issues/7) Add TikTok as a supported platform
- [x] [#18](https://github.com/callmeteus/social-telegram-embedder/issues/18) Add BlueSky as a supported platform
- [x] [#57](https://github.com/callmeteus/social-telegram-embedder/issues/57) Bluesky (bsky.app) support: feed and thread posts with text, author attribution, photos and video thumbnails
- [x] [#65](https://github.com/callmeteus/social-telegram-embedder/issues/65) Release v1.12.0
- [x] [#8](https://github.com/callmeteus/social-telegram-embedder/issues/8) Add a spoiler option below the caption editor
- [x] [#9](https://github.com/callmeteus/social-telegram-embedder/issues/9) Add an option to show the caption above the media
- [x] [#21](https://github.com/callmeteus/social-telegram-embedder/issues/21) X: use authenticated X API as primary source with FixUpX/VxTwitter fallback (with warning for private posts)
- [x] [#22](https://github.com/callmeteus/social-telegram-embedder/issues/22) Em-dash rule in AGENTS.md, repo-wide replacement and real tests for the latest implementations
- [x] [#23](https://github.com/callmeteus/social-telegram-embedder/issues/23) Release v1.11.0
- [x] [#24](https://github.com/callmeteus/social-telegram-embedder/issues/24) Improve Chrome extension reload workflow for development
- [x] [#25](https://github.com/callmeteus/social-telegram-embedder/issues/25) Polish Ctrl multi-select media picker UX
- [x] [#26](https://github.com/callmeteus/social-telegram-embedder/issues/26) Standardize media picker modal header and sticky bottom action
- [x] [#27](https://github.com/callmeteus/social-telegram-embedder/issues/27) Make picker send-to-toast morph fluid
- [x] [#28](https://github.com/callmeteus/social-telegram-embedder/issues/28) Cache destination picker last state and avatar images
- [x] [#29](https://github.com/callmeteus/social-telegram-embedder/issues/29) Make the picker-to-toast transition a real fluid morph
- [x] [#30](https://github.com/callmeteus/social-telegram-embedder/issues/30) Eliminate destination picker blink by seeding cached state on first paint
- [x] [#31](https://github.com/callmeteus/social-telegram-embedder/issues/31) Split setup instructions out of README into SETUP.md
- [x] [#32](https://github.com/callmeteus/social-telegram-embedder/issues/32) Morph progress toast into result toast and speed up picker morph
- [x] [#33](https://github.com/callmeteus/social-telegram-embedder/issues/33) Hold result toast longer after morph and keep README free of setup sections
- [x] [#34](https://github.com/callmeteus/social-telegram-embedder/issues/34) Sync ROADMAP.md with GitHub issues in both directions
- [x] **R-002** One-click send from X: button in the tweet action bar on timeline and tweet detail pages ([#40](https://github.com/callmeteus/social-telegram-embedder/issues/40))
  priority: high · status: done
- [x] **R-003** Telegram bot channels: multi-channel config with friendly names, reorder, test and remove, plus channel discovery from pending bot updates ([#41](https://github.com/callmeteus/social-telegram-embedder/issues/41))
  priority: high · status: done
- [x] **R-004** Rich Telegram posts: native media attachments, FixupX/fxtwitter links, and download-and-reupload fallback when Telegram cannot fetch a media URL ([#42](https://github.com/callmeteus/social-telegram-embedder/issues/42))
  priority: high · status: done
- [x] **R-005** Facebook support: send button on Facebook posts with text, photos, videos and author attribution ([#43](https://github.com/callmeteus/social-telegram-embedder/issues/43))
  priority: high · status: done
- [x] **R-006** Multi-provider connections: config v4 with a connections list, automatic migration from older configs, quota-safe sync storage ([#44](https://github.com/callmeteus/social-telegram-embedder/issues/44))
  priority: high · status: done
- [x] **R-007** Options page rework: connections list, bot connection editor, first-run setup wizard and deep-linkable routes ([#45](https://github.com/callmeteus/social-telegram-embedder/issues/45))
  priority: high · status: done
- [x] **R-008** Telegram account login: sign in with QR code or phone (code + 2FA), app keys stored on the device only, lazy session restore ([#46](https://github.com/callmeteus/social-telegram-embedder/issues/46))
  priority: high · status: done
- [x] **R-009** Send as your Telegram account: post to any chat the account can write to, including large media and formatted captions ([#47](https://github.com/callmeteus/social-telegram-embedder/issues/47))
  priority: high · status: done
- [x] **R-010** Multi-destination send: one click sends the post to up to 10 chats across bots and the account, with per-destination results ([#48](https://github.com/callmeteus/social-telegram-embedder/issues/48))
  priority: high · status: done
- [x] **R-011** Destination picker: bots and account chats merged, multi-select, search, recent destinations, Enter marks and Ctrl/Cmd+Enter sends ([#49](https://github.com/callmeteus/social-telegram-embedder/issues/49))
  priority: high · status: done
- [x] **R-012** Pinned destinations: pin chats from the picker, drag to reorder, Telegram pinned chats shown with a short "Pinned" badge ([#50](https://github.com/callmeteus/social-telegram-embedder/issues/50))
  priority: medium · status: done
- [x] **R-013** Chat list cache: dialogs saved page by page so the picker opens instantly and fills in progressively ([#51](https://github.com/callmeteus/social-telegram-embedder/issues/51))
  priority: medium · status: done
- [x] **R-014** Telegram folders: folder tags on each chat, search by folder name, icons for groups, channels and bots ([#52](https://github.com/callmeteus/social-telegram-embedder/issues/52))
  priority: medium · status: done
- [x] **R-015** Chat photos: avatars loaded with a concurrency limit and retried after failures instead of falling back to initials forever ([#53](https://github.com/callmeteus/social-telegram-embedder/issues/53))
  priority: low · status: done
- [x] **R-016** Send progress feedback: indeterminate progress bar and elapsed-time counter while a send has no percentage yet ([#54](https://github.com/callmeteus/social-telegram-embedder/issues/54))
  priority: medium · status: done
- [x] **R-017** Facebook extraction fixes: videos with background music, obfuscated Messenger cards, shared posts with comment plus original text and co-authors, avatar status text no longer leaking into the author name ([#55](https://github.com/callmeteus/social-telegram-embedder/issues/55))
  priority: high · status: done
- [x] **R-018** Telegram folder diagnostics: debug log with chats per folder and how many accept posts from the account ([#56](https://github.com/callmeteus/social-telegram-embedder/issues/56))
  priority: low · status: done

## Deferred
