// -------------------------------------------------------------
// Bilibili Danmaku (Bullet Chat) Client Engine
// -------------------------------------------------------------

const container = document.getElementById('danmaku-container');
const statusText = document.getElementById('status-text');
const pulseDot = document.querySelector('.pulse-dot');
const testBtn = document.getElementById('test-btn');
const controlOverlay = document.getElementById('control-overlay');

// Check URL parameters for OBS / transparent mode and visual customization
const urlParams = new URLSearchParams(window.location.search);
const rootStyle = document.documentElement.style;
const isObsMode = urlParams.get('transparent') === 'true' || urlParams.get('obs') === 'true';
if (isObsMode) {
  document.body.classList.add('transparent');
  controlOverlay.style.display = 'none';
}

function normalizeColor(raw) {
  const value = raw?.trim();
  if (!value) return null;
  return /^[0-9a-f]{3,8}$/i.test(value) ? `#${value}` : value;
}

function parsePositiveNumber(raw) {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

const textColor = normalizeColor(urlParams.get('textColor'));
if (textColor) {
  rootStyle.setProperty('--text-primary', textColor);
}

const outlineColorParam = urlParams.get('outlineColor')?.trim();
const outlineWidthParam = urlParams.get('outlineWidth')?.trim();
if (outlineColorParam) {
  if (outlineColorParam.toLowerCase() === 'none') {
    rootStyle.setProperty('--outline-width', '0px');
  } else {
    rootStyle.setProperty('--outline-color', normalizeColor(outlineColorParam));
    if (!outlineWidthParam) {
      rootStyle.setProperty('--outline-width', '3px');
    }
  }
}

if (outlineWidthParam) {
  const width = /^\d+(\.\d+)?$/.test(outlineWidthParam)
    ? `${outlineWidthParam}px`
    : outlineWidthParam;
  rootStyle.setProperty('--outline-width', width);
}

const fontSizeParam = urlParams.get('fontSize')?.trim();
let fontSizePx = 32;
if (fontSizeParam) {
  if (/^\d+(\.\d+)?$/.test(fontSizeParam)) {
    fontSizePx = Math.max(10, Number(fontSizeParam));
    rootStyle.setProperty('--font-size', `${fontSizePx}px`);
  } else {
    rootStyle.setProperty('--font-size', fontSizeParam);
    const pxMatch = fontSizeParam.match(/^(\d+(?:\.\d+)?)px$/i);
    if (pxMatch) fontSizePx = Math.max(10, Number(pxMatch[1]));
  }
}

const opacityParam = parsePositiveNumber(urlParams.get('opacity'));
if (opacityParam !== null) {
  rootStyle.setProperty('--danmaku-opacity', String(Math.min(1, Math.max(0.05, opacityParam))));
}

const SPEED_MULTIPLIER = parsePositiveNumber(urlParams.get('speed')) ?? 1.25; // >1 is faster, <1 is slower
const maxLanesParam = parsePositiveNumber(urlParams.get('maxLanes'));
const maxLanes = maxLanesParam !== null ? Math.max(1, Math.floor(maxLanesParam)) : Infinity;

// Memoized HSL username colors for high visibility on dark backgrounds
const colorCache = new Map();
function getTwitchColor(username) {
  let color = colorCache.get(username);
  if (color) return color;

  let hash = 0;
  for (let i = 0; i < username.length; i++) {
    hash = username.charCodeAt(i) + ((hash << 5) - hash);
  }
  color = `hsl(${Math.abs(hash % 360)}, 95%, 65%)`;
  colorCache.set(username, color);
  return color;
}

// Danmaku lane management (avoids horizontal and vertical overlap)
const LANE_HEIGHT = Math.ceil(fontSizePx * 1.56); // ~50px at 32px font for breathing room
const HORIZONTAL_GAP_PX = 64;
const AVG_CHAR_WIDTH_PX = Math.ceil(fontSizePx * 0.625); // ~20px at 32px font
const BASE_DURATION_SEC = 20.0;
let viewportWidth = window.innerWidth;
let totalLanes = 10;
const lanes = []; // { exitAt: number, tailClearAt: number, speed: number }

function updateLayout() {
  viewportWidth = window.innerWidth;
  const containerHeight = container.clientHeight || window.innerHeight * (isObsMode ? 1 : 0.85);
  const fitLanes = Math.max(1, Math.floor(containerHeight / LANE_HEIGHT));
  totalLanes = Math.min(fitLanes, maxLanes);

  while (lanes.length < totalLanes) {
    lanes.push({ exitAt: 0, tailClearAt: 0, speed: 0 });
  }
}
window.addEventListener('resize', updateLayout);
updateLayout();

function allocateLane(estWidth, durationMs, speed) {
  const now = Date.now();
  const tailClearMs = (estWidth + HORIZONTAL_GAP_PX) / speed;
  const exitAt = now + durationMs;

  // 1. Pick randomly among completely empty lanes (previous message has left the screen)
  const emptyLanes = [];
  for (let i = 0; i < totalLanes; i++) {
    if (lanes[i].exitAt <= now) {
      emptyLanes.push(i);
    }
  }
  if (emptyLanes.length > 0) {
    const chosen = emptyLanes[Math.floor(Math.random() * emptyLanes.length)];
    lanes[chosen] = { exitAt, tailClearAt: now + tailClearMs, speed };
    return chosen;
  }

  // 2. Pick randomly among lanes whose tail has cleared and won't be caught up to
  const readyLanes = [];
  let bestLane = 0;
  let earliestReady = Infinity;
  for (let i = 0; i < totalLanes; i++) {
    const lane = lanes[i];
    const catchupSafeAt = speed > lane.speed ? lane.exitAt : lane.tailClearAt;
    const readyAt = Math.max(lane.tailClearAt, catchupSafeAt);
    if (readyAt <= now) {
      readyLanes.push(i);
    }
    if (readyAt < earliestReady) {
      earliestReady = readyAt;
      bestLane = i;
    }
  }
  if (readyLanes.length > 0) {
    const chosen = readyLanes[Math.floor(Math.random() * readyLanes.length)];
    lanes[chosen] = { exitAt, tailClearAt: now + tailClearMs, speed };
    return chosen;
  }

  // 3. All lanes busy: pick the one that frees up soonest
  lanes[bestLane] = {
    exitAt: Math.max(lanes[bestLane].exitAt, exitAt),
    tailClearAt: Math.max(earliestReady, now) + tailClearMs,
    speed,
  };
  return bestLane;
}

function appendMessageWithEmotes(parent, msg, emotes) {
  if (!Array.isArray(emotes) || emotes.length === 0) {
    parent.appendChild(document.createTextNode(msg));
    return;
  }

  // Twitch emote indices are Unicode code point offsets, so split with Array.from
  const chars = Array.from(msg);
  let cursor = 0;

  for (const emote of emotes) {
    if (!emote || typeof emote.id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(emote.id)) continue;
    const start = emote.start;
    const end = emote.end;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < cursor || end < start || start >= chars.length) {
      continue;
    }

    if (start > cursor) {
      parent.appendChild(document.createTextNode(chars.slice(cursor, start).join('')));
    }

    const emoteName = chars.slice(start, end + 1).join('');
    const img = document.createElement('img');
    img.className = 'danmaku-emote';
    img.src = `https://static-cdn.jtvnw.net/emoticons/v2/${emote.id}/default/dark/2.0`;
    img.alt = emoteName;
    img.decoding = 'async';
    parent.appendChild(img);

    cursor = end + 1;
  }

  if (cursor < chars.length) {
    parent.appendChild(document.createTextNode(chars.slice(cursor).join('')));
  }
}

const BADGE_LABELS = {
  broadcaster: 'LIVE',
  moderator: 'MOD',
  vip: 'VIP',
  subscriber: 'SUB',
};

function appendBadges(parent, badges) {
  if (!Array.isArray(badges) || badges.length === 0) return 0;
  let added = 0;
  for (const badge of badges) {
    const label = BADGE_LABELS[badge];
    if (!label) continue;
    const pill = document.createElement('span');
    pill.className = `danmaku-badge badge-${badge}`;
    pill.textContent = label;
    parent.appendChild(pill);
    added++;
  }
  return added;
}

function spawnDanmaku(user, msg, options = {}) {
  const { color, badges, emotes } = options;
  const danmaku = document.createElement('div');
  danmaku.className = 'danmaku-item';

  const badgeCount = appendBadges(danmaku, badges);

  const userSpan = document.createElement('span');
  userSpan.className = 'user';
  userSpan.style.color = typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)
    ? color
    : getTwitchColor(user);
  userSpan.textContent = user;

  danmaku.appendChild(userSpan);
  danmaku.appendChild(document.createTextNode(': '));
  appendMessageWithEmotes(danmaku, msg, emotes);

  // Longer messages travel slightly faster to clear the screen
  const lengthFactor = Math.min(msg.length / 50, 1.5);
  const durationMs = (Math.max(12.0, BASE_DURATION_SEC - lengthFactor * 4.0) / SPEED_MULTIPLIER) * 1000;

  // Estimate width from character count (plus badges and inline emotes) to keep animations layout-read-free
  const badgeWidthBonus = badgeCount * 46;
  const emoteWidthBonus = Array.isArray(emotes) ? emotes.length * 24 : 0;
  const estWidth = Math.max(120, (user.length + msg.length + 2) * AVG_CHAR_WIDTH_PX + badgeWidthBonus + emoteWidthBonus);
  const speed = (viewportWidth + estWidth) / durationMs;

  const laneIndex = allocateLane(estWidth, durationMs, speed);
  danmaku.style.top = `${laneIndex * LANE_HEIGHT + 10}px`;
  container.appendChild(danmaku);

  // Compositor-only animation: translate3d(-100%) clears the element's own width with zero layout read
  const animation = danmaku.animate(
    [
      { transform: `translate3d(${viewportWidth}px, 0, 0)` },
      { transform: 'translate3d(-100%, 0, 0)' },
    ],
    {
      duration: durationMs,
      easing: 'linear',
    }
  );

  animation.onfinish = () => {
    danmaku.remove();
  };
}

// WebSocket connection with deduplicated reconnect timer
const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const wsUrl = `${wsProtocol}//${window.location.host}/ws`;
let reconnectTimer;

function setStatus(text, state) {
  statusText.textContent = text;
  pulseDot.classList.remove('connected', 'waiting');
  if (state) pulseDot.classList.add(state);
}

function updateIrcStatus(irc) {
  if (irc === 'connected') {
    setStatus('Connected to Twitch', 'connected');
  } else if (irc === 'connecting') {
    setStatus('Connecting to Twitch...', 'waiting');
  } else {
    setStatus('Twitch IRC disconnected');
  }
}

function connectWebSocket() {
  clearTimeout(reconnectTimer);
  setStatus('Connecting...');

  const socket = new WebSocket(wsUrl);

  socket.onopen = () => {
    setStatus('Waiting for Twitch...', 'waiting');
    console.log('Connected to local Twitch relayer');
  };

  socket.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data.type === 'status') {
        updateIrcStatus(data.irc);
      } else if (data.user && data.msg) {
        spawnDanmaku(data.user, data.msg, {
          color: data.color,
          badges: data.badges,
          emotes: data.emotes,
        });
      }
    } catch (err) {
      console.error('Error reading WebSocket payload:', err);
    }
  };

  socket.onclose = () => {
    setStatus('Reconnecting...');
    console.log('Socket closed. Retrying in 3 seconds...');
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connectWebSocket, 3000);
  };

  socket.onerror = (err) => {
    console.error('Socket error:', err);
    socket.close();
  };
}

connectWebSocket();

// Skip simulator wiring when running headless in OBS mode
if (!isObsMode) {
  const SIMULATED_USERS = [
    'Ninja', 'Shroud', 'xQc', 'Pokimane', 'Lirik', 'Asmongold', 'Summit1g',
    'KaiCenat', 'Ibai', 'Amouranth', 'GamerPro99', 'TwitchChatLover',
  ];
  const SIMULATED_MESSAGES = [
    'POGGERS!!!', 'Wow, that play was absolutely insane!', 'KEKW', 'LULW is this real life?',
    'GG WP!', 'Can we get some hype in the chat?! 🚀🚀🚀', 'Hello from the browser overlay!',
    'bilibili style chat is extremely satisfying to watch.', 'danmaku rules!',
    'Is the stream lagging or is it just me?', 'No way, he actually did it!', 'pog!',
    'EZ Clap', 'this is so clean! 🔥', 'catJAM', 'monkaW',
  ];

  testBtn.addEventListener('click', () => {
    const randomUser = SIMULATED_USERS[Math.floor(Math.random() * SIMULATED_USERS.length)];
    const randomMsg = SIMULATED_MESSAGES[Math.floor(Math.random() * SIMULATED_MESSAGES.length)];
    spawnDanmaku(randomUser, randomMsg);
  });
}
