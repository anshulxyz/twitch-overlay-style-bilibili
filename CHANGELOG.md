# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.0] - 2026-12-27

### Added
- Twitch IRC connection state forwarding (`connecting`, `connected`, `disconnected`) over `/ws`, with amber/green/red status indicator states in the overlay.
- Graceful shutdown handling on `SIGINT` and `SIGTERM` (clears recurring and reconnect timers, closes Twitch IRC and browser WebSockets, shuts down HTTP server cleanly).
- `ROADMAP.md` tracking future improvement ideas (with IRC status and graceful shutdown marked complete).
- `typecheck` script (`tsc --noEmit`) in `package.json`.

### Changed
- Migrated runtime and tooling from Bun to Node.js (`v23.6+` native TypeScript execution) and npm.
- Replaced `Bun.serve`, `Bun.file`, and `Bun.spawn` with `node:http`, `node:fs`, `node:child_process`, and `ws` (`WebSocketServer`).
- Replaced `bun.lock` with `package-lock.json` and switched `tsconfig.json` to `NodeNext` with `erasableSyntaxOnly: true`.
- Updated `Makefile` `run` target to invoke `npm start`.
- Updated `README.md` for Node.js, npm, `npm run typecheck`, and optional `click.mp3`.

### Removed
- Removed `@types/bun` and `bun.lock`.

## [1.0.0] - 2026-12-26

### Added
- Anonymous, read-only Twitch IRC client with line-by-line `PRIVMSG` parsing and automatic 3-second reconnect.
- Local sound alert playback (`click.mp3`) via `afplay` (macOS) or `aplay` (Linux), with startup existence check and silenced stdio.
- Configurable `PORT` environment variable (defaults to `3000`) and documented in `README.md`.
- Transparent Bilibili-style danmaku browser overlay with lane allocation, built-in message simulator, and OBS Browser Source mode (`?obs=true` / `?transparent=true`).
- Optional recurring overlay reminders via `recurring.json`.
- `start` script in `package.json`.

### Changed
- Cached static assets (`index.html`, `index.css`, `client.js`) in memory at startup and guarded broadcasts when no browser clients are connected.
- Eliminated forced synchronous layouts (`getBoundingClientRect()`) in the danmaku engine using compositor-only `translate3d(-100%, 0, 0)` animations and cached viewport width.
- Memoized username HSL colors and skipped simulator binding in OBS mode.
- Replaced blocking external Google Fonts `@import` with the native system font stack.
- Replaced stacked `text-shadow` outlines with `-webkit-text-stroke` and `paint-order: stroke fill`.
- Expanded `#danmaku-container` to `100%` height in OBS/transparent mode.

### Fixed
- Guarded browser WebSocket reconnects with `clearTimeout` to avoid duplicate retry loops.
- Fixed wildcard typos in `.gitignore` (`*.log` and `report.*.json`).
- Counted only valid entries when logging started recurring messages.

### Removed
- Removed unused `typescript` `peerDependencies` from `package.json`, unused `jsx` config from `tsconfig.json`, and dead CSS/JS rules.

[Unreleased]: https://github.com/anshulxyz/twitch-overlay-style-bilibili/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/anshulxyz/twitch-overlay-style-bilibili/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/anshulxyz/twitch-overlay-style-bilibili/releases/tag/v1.0.0
