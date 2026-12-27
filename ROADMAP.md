# Feature Roadmap & Ideas

Candidate improvements that fit `twitch-chat-alert`'s lean, read-only design.

## Chat & Rendering

- [ ] **Twitch IRCv3 tags (`CAP REQ :twitch.tv/tags`)** — Use each chatter's real Twitch username color, display name, and badges (mod/sub/VIP/broadcaster) instead of hashed colors. Still read-only and requires no OAuth token.
- [ ] **Emote rendering** — Parse the IRCv3 `emotes=` tag and render Twitch CDN emote images inline inside danmaku messages.
- [ ] **True collision-free lane allocation** — Replace the fixed `2500ms`/`2000ms` cooldowns in `allocateLane()` with width/velocity-based clear timestamps so fast short messages cannot catch up to slow long messages.
- [ ] **URL query-param customization for OBS** — Support options like `?speed=1.5&fontSize=24&opacity=0.9&maxLanes=8` directly in the OBS Browser Source URL without editing CSS or JS.
- [ ] **Convert `client.js` to `client.ts`** — Move the full codebase to TypeScript (compiled with `tsc` to a gitignored `dist/` or type-stripped in memory at startup).

## Alerts & Moderation

- [ ] **Sound alert cooldown / burst throttling** — Add an optional `SOUND_COOLDOWN_MS` (e.g., `250`) to prevent overlapping `afplay`/`aplay` processes and audio clipping during raids or hype bursts.
- [ ] **Command, bot, and spam filtering** — Optional ignore list (`IGNORE_USERS=nightbot,streamelements`), skipping `!commands`, or stripping URLs/excessive repeats from the overlay.
- [ ] **Hot-reload `recurring.json`** — Watch `recurring.json` with `fs.watch` so stream reminders can be updated without restarting the server.

## Developer & Operator Experience

- [x] **Twitch IRC connection status in the overlay** — Forward IRC connection state over `/ws` so the status indicator reflects whether the server is connected to Twitch, not just the local WebSocket.
- [x] **Clean shutdown (`SIGINT` / `SIGTERM`)** — Clear recurring intervals, close both WebSockets, and close the HTTP server gracefully on exit.
