import { type ServerWebSocket } from "bun";

const CHANNEL = process.env.CHANNEL?.trim();
if (!CHANNEL) {
  console.error("Error: CHANNEL environment variable is required (e.g., CHANNEL=your_channel bun run index.ts)");
  process.exit(1);
}
const SOUND_FILE = 'click.mp3'; // Ensure this file exists in your folder!

async function playSound() {
  try {
    if (process.platform === "darwin") {
      await Bun.spawn(["afplay", SOUND_FILE]);
    } else {
      // Linux (requires 'aplay' or 'paplay' which are standard)
      await Bun.spawn(["aplay", SOUND_FILE]);
    }
  } catch (err) {
    console.error("Failed to play sound:", err);
  }
}

// Keep track of connected browser clients
const clients = new Set<ServerWebSocket<unknown>>();

async function startRecurringMessages() {
  const recurringFile = './recurring.json';
  try {
    const file = Bun.file(recurringFile);
    if (await file.exists()) {
      const items = await file.json();
      for (const item of items) {
        if (item.text && item.duration) {
          setInterval(() => {
            const payload = JSON.stringify({ user: '⚠️', msg: item.text });
            for (const client of clients) {
              client.send(payload);
            }
          }, item.duration);
        }
      }
      console.log(`⏱️ Started ${items.length} recurring messages from ${recurringFile}`);
    }
  } catch (err) {
    console.error(`Failed to load recurring messages:`, err);
  }
}
startRecurringMessages();

// Start the Bun server to serve the HTML view and WebSocket
const server = Bun.serve({
  port: 3000,
  fetch(req, server) {
    const url = new URL(req.url);

    if (url.pathname === "/ws") {
      const upgraded = server.upgrade(req);
      if (upgraded) {
        return undefined; // Handled by Bun
      }
      return new Response("Upgrade failed", { status: 400 });
    }

    if (url.pathname === "/" || url.pathname === "/index.html") {
      return new Response(Bun.file("./index.html"), {
        headers: { 
          "Content-Type": "text/html",
          "Cache-Control": "no-store, no-cache, must-revalidate"
        }
      });
    }

    if (url.pathname === "/index.css") {
      return new Response(Bun.file("./index.css"), {
        headers: { 
          "Content-Type": "text/css",
          "Cache-Control": "no-store, no-cache, must-revalidate"
        }
      });
    }

    if (url.pathname === "/client.js") {
      return new Response(Bun.file("./client.js"), {
        headers: { 
          "Content-Type": "application/javascript",
          "Cache-Control": "no-store, no-cache, must-revalidate"
        }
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
    message(ws, message) {
      // No incoming messages expected from the client for static channel setup, but standard handler is here
    }
  }
});

console.log(`🚀 Live Bilibili Danmaku view is running at: http://localhost:3000`);

// Connect to Twitch IRC
const socket = new WebSocket('wss://irc-ws.chat.twitch.tv:443');

socket.addEventListener('open', () => {
    socket.send('PASS SCHMOOPIE'); 
    socket.send('NICK justinfan12345'); 
    socket.send(`JOIN #${CHANNEL.toLowerCase()}`);
    console.log(`🔊 Monitoring #${CHANNEL} with sound alerts enabled!`);
});

socket.addEventListener('message', (event) => {
    const raw = typeof event.data === 'string' ? event.data : String(event.data);

    // Stay connected
    if (raw.startsWith('PING')) {
        socket.send('PONG :tmi.twitch.tv');
        return;
    }

    // On every new message
    if (raw.includes('PRIVMSG')) {
        // Play the sound!
        playSound();

        // Parse Twitch IRC message format
        const user = raw.match(/:(\w+)!/)?.[1] || "User";
        const msgMatch = raw.split('PRIVMSG')[1]?.split(':');
        const msg = msgMatch ? msgMatch.slice(1).join(':') : "";
        const cleanMsg = msg.trim();

        console.log(`[${new Date().toLocaleTimeString()}] ${user}: ${cleanMsg}`);

        // Broadcast to all connected web clients
        const payload = JSON.stringify({ user, msg: cleanMsg });
        for (const client of clients) {
            client.send(payload);
        }
    }
});

