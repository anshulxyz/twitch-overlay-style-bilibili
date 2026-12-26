import { type ServerWebSocket } from "bun";

const CHANNEL = process.env.CHANNEL?.trim().toLowerCase();
if (!CHANNEL) {
  console.error("Error: CHANNEL environment variable is required (e.g., CHANNEL=your_channel bun run index.ts)");
  process.exit(1);
}

const PORT = Number(process.env.PORT) || 3000;
const SOUND_FILE = "click.mp3";
const SOUND_PLAYER = process.platform === "darwin" ? "afplay" : "aplay";
const HAS_SOUND_FILE = await Bun.file(SOUND_FILE).exists();

if (!HAS_SOUND_FILE) {
  console.warn(`Warning: ${SOUND_FILE} not found; sound alerts are disabled.`);
}

function playSound() {
  if (!HAS_SOUND_FILE) return;
  try {
    Bun.spawn([SOUND_PLAYER, SOUND_FILE], {
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    });
  } catch (err) {
    console.error("Failed to play sound:", err);
  }
}

const clients = new Set<ServerWebSocket<unknown>>();

function broadcast(user: string, msg: string) {
  if (clients.size === 0) return;
  const payload = JSON.stringify({ user, msg });
  for (const client of clients) {
    client.send(payload);
  }
}

async function startRecurringMessages() {
  const recurringFile = "./recurring.json";
  try {
    const file = Bun.file(recurringFile);
    if (!(await file.exists())) return;

    const items = await file.json();
    let count = 0;
    for (const item of items) {
      if (item?.text && typeof item.duration === "number" && item.duration > 0) {
        setInterval(() => broadcast("⚠️", item.text), item.duration);
        count++;
      }
    }
    if (count > 0) {
      console.log(`⏱️ Started ${count} recurring messages from ${recurringFile}`);
    }
  } catch (err) {
    console.error("Failed to load recurring messages:", err);
  }
}

const STATIC_ASSETS = new Map<string, { body: ArrayBuffer; contentType: string }>();
const ASSET_FILES: Array<[route: string, path: string, contentType: string]> = [
  ["/", "./index.html", "text/html; charset=utf-8"],
  ["/index.css", "./index.css", "text/css; charset=utf-8"],
  ["/client.js", "./client.js", "application/javascript; charset=utf-8"],
];

for (const [route, path, contentType] of ASSET_FILES) {
  STATIC_ASSETS.set(route, {
    body: await Bun.file(path).arrayBuffer(),
    contentType,
  });
}
const indexHtml = STATIC_ASSETS.get("/");
if (indexHtml) {
  STATIC_ASSETS.set("/index.html", indexHtml);
}

startRecurringMessages();

Bun.serve({
  port: PORT,
  fetch(req, server) {
    const { pathname } = new URL(req.url);

    if (pathname === "/ws") {
      return server.upgrade(req)
        ? undefined
        : new Response("Upgrade failed", { status: 400 });
    }

    const asset = STATIC_ASSETS.get(pathname);
    if (asset) {
      return new Response(asset.body, {
        headers: {
          "Content-Type": asset.contentType,
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      });
    }

    return new Response("Not Found", { status: 404 });
  },
  websocket: {
    open(ws) {
      clients.add(ws);
      console.log(`🔌 Browser client connected. Total clients: ${clients.size}`);
    },
    close(ws) {
      clients.delete(ws);
      console.log(`🔌 Browser client disconnected. Total clients: ${clients.size}`);
    },
    message() {},
  },
});

console.log(`🚀 Live Bilibili Danmaku view is running at: http://localhost:${PORT}`);

const IRC_RECONNECT_MS = 3000;
let ircReconnectTimer: ReturnType<typeof setTimeout> | undefined;

function handleIrcLine(line: string, socket: WebSocket) {
  if (!line) return;

  if (line.startsWith("PING")) {
    socket.send("PONG :tmi.twitch.tv");
    return;
  }

  // Standard anonymous Twitch IRC format: ":user!user@user.tmi.twitch.tv PRIVMSG #channel :message"
  const privmsgIdx = line.indexOf(" PRIVMSG ");
  if (privmsgIdx === -1) return;

  const prefix = line.slice(0, privmsgIdx);
  const rest = line.slice(privmsgIdx + 9);
  const msgIdx = rest.indexOf(" :");
  if (msgIdx === -1) return;

  const bangIdx = prefix.indexOf("!");
  const user = bangIdx > 1 ? prefix.slice(1, bangIdx) : "User";
  const cleanMsg = rest.slice(msgIdx + 2).trim();

  playSound();
  console.log(`[${new Date().toLocaleTimeString()}] ${user}: ${cleanMsg}`);
  broadcast(user, cleanMsg);
}

function connectTwitchIrc() {
  clearTimeout(ircReconnectTimer);
  const socket = new WebSocket("wss://irc-ws.chat.twitch.tv:443");

  socket.addEventListener("open", () => {
    socket.send("PASS SCHMOOPIE");
    socket.send("NICK justinfan12345");
    socket.send(`JOIN #${CHANNEL}`);
    console.log(`🔊 Monitoring #${CHANNEL} with sound alerts enabled!`);
  });

  socket.addEventListener("message", (event) => {
    const raw = typeof event.data === "string" ? event.data : String(event.data);
    for (const line of raw.split("\r\n")) {
      handleIrcLine(line, socket);
    }
  });

  socket.addEventListener("close", () => {
    console.warn(`Twitch IRC disconnected. Reconnecting in ${IRC_RECONNECT_MS / 1000}s...`);
    clearTimeout(ircReconnectTimer);
    ircReconnectTimer = setTimeout(connectTwitchIrc, IRC_RECONNECT_MS);
  });

  socket.addEventListener("error", (err) => {
    console.error("Twitch IRC error:", err);
  });
}

connectTwitchIrc();
