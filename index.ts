import http from "node:http";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, watch, type FSWatcher } from "node:fs";
import { WebSocketServer, type WebSocket as WsClient } from "ws";

const CHANNEL = process.env.CHANNEL?.trim().toLowerCase();
if (!CHANNEL) {
  console.error("Error: CHANNEL environment variable is required (e.g., CHANNEL=your_channel npm start)");
  process.exit(1);
}

const PORT = Number(process.env.PORT) || 3000;
const SOUND_FILE = "click.mp3";
const SOUND_PLAYER = process.platform === "darwin" ? "afplay" : "aplay";
const HAS_SOUND_FILE = existsSync(SOUND_FILE);

if (!HAS_SOUND_FILE) {
  console.warn(`Warning: ${SOUND_FILE} not found; sound alerts are disabled.`);
}

function playSound() {
  if (!HAS_SOUND_FILE) return;
  try {
    const child = spawn(SOUND_PLAYER, [SOUND_FILE], {
      stdio: "ignore",
      detached: true,
    });
    child.on("error", (err) => {
      console.error("Failed to play sound:", err);
    });
    child.unref();
  } catch (err) {
    console.error("Failed to play sound:", err);
  }
}

const clients = new Set<WsClient>();

let ircState: "connecting" | "connected" | "disconnected" = "connecting";

function broadcastStatus(state: typeof ircState) {
  ircState = state;
  if (clients.size === 0) return;
  const payload = JSON.stringify({ type: "status", irc: state });
  for (const client of clients) {
    if (client.readyState === client.OPEN) {
      client.send(payload);
    }
  }
}

type EmoteSpan = { id: string; start: number; end: number };
type ChatMeta = {
  color?: string;
  badges?: string[];
  emotes?: EmoteSpan[];
};
type ParsedTags = {
  displayName?: string;
  color?: string;
  badges: string[];
  emotes: EmoteSpan[];
};

const DISPLAY_BADGES = new Set(["broadcaster", "moderator", "vip", "subscriber"]);

function broadcast(user: string, msg: string, meta?: ChatMeta) {
  if (clients.size === 0) return;
  const payload: { user: string; msg: string; color?: string; badges?: string[]; emotes?: EmoteSpan[] } = {
    user,
    msg,
  };
  if (meta?.color) payload.color = meta.color;
  if (meta?.badges?.length) payload.badges = meta.badges;
  if (meta?.emotes?.length) payload.emotes = meta.emotes;

  const serialized = JSON.stringify(payload);
  for (const client of clients) {
    if (client.readyState === client.OPEN) {
      client.send(serialized);
    }
  }
}

function parseIrcTags(tagsPart: string): ParsedTags {
  const result: ParsedTags = { badges: [], emotes: [] };

  for (const tag of tagsPart.split(";")) {
    const eqIdx = tag.indexOf("=");
    if (eqIdx === -1) continue;
    const key = tag.slice(0, eqIdx);
    const value = tag.slice(eqIdx + 1);
    if (!value) continue;

    if (key === "display-name") {
      result.displayName = value;
    } else if (key === "color") {
      if (/^#[0-9a-f]{6}$/i.test(value)) {
        result.color = value;
      }
    } else if (key === "badges") {
      for (const entry of value.split(",")) {
        const name = entry.split("/")[0];
        if (name && DISPLAY_BADGES.has(name)) {
          result.badges.push(name);
        }
      }
    } else if (key === "emotes") {
      for (const entry of value.split("/")) {
        const colonIdx = entry.indexOf(":");
        if (colonIdx <= 0) continue;
        const id = entry.slice(0, colonIdx);
        if (!/^[A-Za-z0-9_-]+$/.test(id)) continue;

        for (const range of entry.slice(colonIdx + 1).split(",")) {
          const dashIdx = range.indexOf("-");
          if (dashIdx <= 0) continue;
          const start = Number(range.slice(0, dashIdx));
          const end = Number(range.slice(dashIdx + 1));
          if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start) {
            result.emotes.push({ id, start, end });
          }
        }
      }
      result.emotes.sort((a, b) => a.start - b.start);
    }
  }

  return result;
}

const RECURRING_FILE = "recurring.json";
const RECURRING_PATH = `./${RECURRING_FILE}`;
const recurringTimers: ReturnType<typeof setInterval>[] = [];
let recurringWatcher: FSWatcher | undefined;
let recurringReloadTimer: ReturnType<typeof setTimeout> | undefined;

function clearRecurringTimers() {
  for (const timer of recurringTimers) {
    clearInterval(timer);
  }
  recurringTimers.length = 0;
}

function loadRecurringMessages(isReload = false) {
  if (!existsSync(RECURRING_PATH)) {
    if (isReload && recurringTimers.length > 0) {
      clearRecurringTimers();
      console.log(`⏱️ Stopped recurring messages (${RECURRING_PATH} removed)`);
    }
    return;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(RECURRING_PATH, "utf8"));
  } catch (err) {
    console.error("Failed to parse recurring messages (keeping previous schedule):", err);
    return;
  }

  if (!Array.isArray(parsed)) {
    console.error("Failed to load recurring messages: expected a JSON array (keeping previous schedule)");
    return;
  }

  clearRecurringTimers();
  for (const item of parsed) {
    if (item?.text && typeof item.duration === "number" && item.duration > 0) {
      recurringTimers.push(setInterval(() => broadcast("⚠️", item.text), item.duration));
    }
  }

  const verb = isReload ? "Reloaded" : "Started";
  console.log(`⏱️ ${verb} ${recurringTimers.length} recurring messages from ${RECURRING_PATH}`);
}

function watchRecurringMessages() {
  try {
    recurringWatcher = watch(".", (_event, filename) => {
      if (filename !== RECURRING_FILE) return;
      clearTimeout(recurringReloadTimer);
      recurringReloadTimer = setTimeout(() => {
        if (!shuttingDown) loadRecurringMessages(true);
      }, 150);
    });
    recurringWatcher.on("error", (err) => {
      console.error("Failed to watch recurring messages:", err);
    });
  } catch (err) {
    console.error("Failed to watch recurring messages:", err);
  }
}

const STATIC_ASSETS = new Map<string, { body: Buffer; contentType: string }>();
const ASSET_FILES: Array<[route: string, path: string, contentType: string]> = [
  ["/", "./index.html", "text/html; charset=utf-8"],
  ["/index.css", "./index.css", "text/css; charset=utf-8"],
  ["/client.js", "./client.js", "application/javascript; charset=utf-8"],
];

for (const [route, path, contentType] of ASSET_FILES) {
  STATIC_ASSETS.set(route, {
    body: readFileSync(path),
    contentType,
  });
}
const indexHtml = STATIC_ASSETS.get("/");
if (indexHtml) {
  STATIC_ASSETS.set("/index.html", indexHtml);
}

loadRecurringMessages();
watchRecurringMessages();

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const asset = STATIC_ASSETS.get(pathname);
  if (asset) {
    res.writeHead(200, {
      "Content-Type": asset.contentType,
      "Cache-Control": "no-store, no-cache, must-revalidate",
    });
    res.end(asset.body);
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not Found");
});

const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const { pathname } = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (pathname !== "/ws") {
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws) => {
  clients.add(ws);
  console.log(`🔌 Browser client connected. Total clients: ${clients.size}`);
  ws.send(JSON.stringify({ type: "status", irc: ircState }));

  ws.on("close", () => {
    clients.delete(ws);
    console.log(`🔌 Browser client disconnected. Total clients: ${clients.size}`);
  });
});

server.listen(PORT, () => {
  console.log(`🚀 Live Bilibili Danmaku view is running at: http://localhost:${PORT}`);
});

const IRC_RECONNECT_MS = 3000;
let ircReconnectTimer: ReturnType<typeof setTimeout> | undefined;
let currentIrcSocket: WebSocket | undefined;
let shuttingDown = false;

function handleIrcLine(line: string, socket: WebSocket) {
  if (!line) return;

  if (line.startsWith("PING")) {
    socket.send("PONG :tmi.twitch.tv");
    return;
  }

  // Twitch IRCv3 format (with optional leading @tags):
  // "@...;emotes=25:0-4;... :user!user@user.tmi.twitch.tv PRIVMSG #channel :message"
  let tagsPart = "";
  let messageLine = line;
  if (line.startsWith("@")) {
    const tagEndIdx = line.indexOf(" ");
    if (tagEndIdx === -1) return;
    tagsPart = line.slice(1, tagEndIdx);
    messageLine = line.slice(tagEndIdx + 1);
  }

  const privmsgIdx = messageLine.indexOf(" PRIVMSG ");
  if (privmsgIdx === -1) return;

  const prefix = messageLine.slice(0, privmsgIdx);
  const rest = messageLine.slice(privmsgIdx + 9);
  const msgIdx = rest.indexOf(" :");
  if (msgIdx === -1) return;

  const bangIdx = prefix.indexOf("!");
  const login = bangIdx > 1 ? prefix.slice(1, bangIdx) : "User";
  const tags = tagsPart ? parseIrcTags(tagsPart) : undefined;
  const user = tags?.displayName || login;
  const rawMsg = rest.slice(msgIdx + 2);
  const emotes = tags?.emotes ?? [];
  const cleanMsg = emotes.length > 0 ? rawMsg.trimEnd() : rawMsg.trim();

  playSound();
  console.log(`[${new Date().toLocaleTimeString()}] ${user}: ${cleanMsg}`);
  broadcast(user, cleanMsg, {
    color: tags?.color,
    badges: tags?.badges,
    emotes,
  });
}

function connectTwitchIrc() {
  if (shuttingDown) return;
  clearTimeout(ircReconnectTimer);
  broadcastStatus("connecting");
  const socket = new WebSocket("wss://irc-ws.chat.twitch.tv:443");
  currentIrcSocket = socket;

  socket.addEventListener("open", () => {
    socket.send("CAP REQ :twitch.tv/tags");
    socket.send("PASS SCHMOOPIE");
    socket.send("NICK justinfan12345");
    socket.send(`JOIN #${CHANNEL}`);
    broadcastStatus("connected");
    console.log(`🔊 Monitoring #${CHANNEL} with sound alerts enabled!`);
  });

  socket.addEventListener("message", (event) => {
    const raw = typeof event.data === "string" ? event.data : String(event.data);
    for (const line of raw.split("\r\n")) {
      handleIrcLine(line, socket);
    }
  });

  socket.addEventListener("close", () => {
    if (shuttingDown) return;
    broadcastStatus("disconnected");
    console.warn(`Twitch IRC disconnected. Reconnecting in ${IRC_RECONNECT_MS / 1000}s...`);
    clearTimeout(ircReconnectTimer);
    ircReconnectTimer = setTimeout(connectTwitchIrc, IRC_RECONNECT_MS);
  });

  socket.addEventListener("error", (err) => {
    if (!shuttingDown) {
      console.error("Twitch IRC error:", err);
    }
  });
}

function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n🛑 Received ${signal}, shutting down...`);

  clearTimeout(ircReconnectTimer);
  clearTimeout(recurringReloadTimer);
  recurringWatcher?.close();
  clearRecurringTimers();

  if (currentIrcSocket && currentIrcSocket.readyState !== WebSocket.CLOSED) {
    currentIrcSocket.close();
  }

  for (const client of clients) {
    client.close();
  }
  clients.clear();

  const forceExit = setTimeout(() => process.exit(0), 2000);
  forceExit.unref();

  wss.close(() => {
    server.close(() => {
      clearTimeout(forceExit);
      process.exit(0);
    });
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

connectTwitchIrc();
