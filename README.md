# twitch-chat-alert

A lightweight Bun/TypeScript app that connects anonymously to a Twitch channel's IRC chat, plays a local sound alert on each incoming message, and broadcasts messages to a Bilibili-style **danmaku (bullet chat)** browser overlay designed for OBS.

## Features

- Anonymous, read-only Twitch IRC connection (no OAuth token required)
- Local sound alert on every incoming chat message (bring your own `click.mp3`)
- Transparent, lane-managed danmaku overlay served at `http://localhost:3000`
- OBS Browser Source mode (`?obs=true` or `?transparent=true`) that hides the control bar
- Configurable recurring overlay reminders via `recurring.json`
- Built-in **Simulate Chat Message** button for testing without live chat

## Prerequisites

- [Bun](https://bun.sh) (created with v1.2.17)
- A local audio player:
  - **macOS**: `afplay` (built in)
  - **Linux**: `aplay` (note: `aplay` typically supports uncompressed formats like WAV rather than MP3)

## Setup & Usage

1. Install dependencies:

   ```bash
   bun install
   ```

2. Add your own sound effect named **`click.mp3`** in the project root (not included in this repository).

3. Run the server with `CHANNEL` set to your Twitch username:

   ```bash
   CHANNEL=your_channel bun run index.ts
   ```

   You can also use the Makefile:

   ```bash
   CHANNEL=your_channel make run
   ```

4. Open the overlay in your browser:

   - **With controls & simulator:** `http://localhost:3000`
   - **Clean OBS Browser Source:** `http://localhost:3000?obs=true` (or `?transparent=true`)

## Configuration

| Option | Location | Default | Description |
| --- | --- | --- | --- |
| `CHANNEL` | Environment variable | Required | Twitch channel to monitor |
| `PORT` | Environment variable | `3000` | Local HTTP/WebSocket server port |
| `click.mp3` | Project root | None (required by user) | Your own audio file played on each chat message |
| `recurring.json` | Project root | Optional | Periodic `⚠️` overlay messages |

### Recurring Messages (`recurring.json`)

Add an array of objects with `text` and `duration` (in milliseconds):

```json
[
  {
    "text": "Welcome to the stream! Enjoy your stay.",
    "duration": 300000
  },
  {
    "text": "Don't forget to follow if you're having fun!",
    "duration": 540000
  }
]
```

## OBS Setup

1. Add a **Browser** source in OBS.
2. Set the URL to `http://localhost:3000?obs=true`.
3. Match the width and height to your canvas (e.g., `1920` × `1080`).

## Project Structure

- `index.ts` — Bun HTTP/WebSocket server, Twitch IRC client, sound playback, and recurring message scheduler
- `index.html` — Overlay markup and control bar
- `client.js` — WebSocket client (auto-reconnects every 3s), lane allocator, and danmaku animation engine
- `index.css` — Transparent viewport and overlay styling
- `recurring.json` — Scheduled reminder messages
- `click.mp3` — Your own notification sound effect (not included; ignored by git)
- `Makefile` — Shortcut to run the app (`make run`)
