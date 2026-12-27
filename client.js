// -------------------------------------------------------------
// Bilibili Danmaku (Bullet Chat) Client Engine
// -------------------------------------------------------------

const container = document.getElementById('danmaku-container');
const statusText = document.getElementById('status-text');
const pulseDot = document.querySelector('.pulse-dot');
const testBtn = document.getElementById('test-btn');
const controlOverlay = document.getElementById('control-overlay');

// Check URL parameters for OBS / transparent mode
const urlParams = new URLSearchParams(window.location.search);
const isObsMode = urlParams.get('transparent') === 'true' || urlParams.get('obs') === 'true';
if (isObsMode) {
  document.body.classList.add('transparent');
  controlOverlay.style.display = 'none';
}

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

// Danmaku lane management (avoids vertical overlap)
const LANE_HEIGHT = 42;
const SPEED_MULTIPLIER = 1.25; // >1 is faster, <1 is slower
const BASE_DURATION_SEC = 20.0;
let viewportWidth = window.innerWidth;
let totalLanes = 10;
const laneOccupancy = [];

function updateLayout() {
  viewportWidth = window.innerWidth;
  const containerHeight = container.clientHeight || window.innerHeight * (isObsMode ? 1 : 0.85);
  totalLanes = Math.max(3, Math.floor(containerHeight / LANE_HEIGHT));

  while (laneOccupancy.length < totalLanes) {
    laneOccupancy.push(0);
  }
}
window.addEventListener('resize', updateLayout);
updateLayout();

function allocateLane() {
  const now = Date.now();

  for (let i = 0; i < totalLanes; i++) {
    if (laneOccupancy[i] < now) {
      laneOccupancy[i] = now + 2500;
      return i;
    }
  }

  let earliestLane = 0;
  let minTime = laneOccupancy[0];
  for (let i = 1; i < totalLanes; i++) {
    if (laneOccupancy[i] < minTime) {
      minTime = laneOccupancy[i];
      earliestLane = i;
    }
  }

  laneOccupancy[earliestLane] = Math.max(minTime, now) + 2000;
  return earliestLane;
}

function spawnDanmaku(user, msg) {
  const danmaku = document.createElement('div');
  danmaku.className = 'danmaku-item';

  const userSpan = document.createElement('span');
  userSpan.className = 'user';
  userSpan.style.color = getTwitchColor(user);
  userSpan.textContent = user;

  danmaku.appendChild(userSpan);
  danmaku.appendChild(document.createTextNode(`: ${msg}`));

  const laneIndex = allocateLane();
  danmaku.style.top = `${laneIndex * LANE_HEIGHT + 10}px`;
  container.appendChild(danmaku);

  // Longer messages travel slightly faster to clear the screen
  const lengthFactor = Math.min(msg.length / 50, 1.5);
  const durationMs = (Math.max(12.0, BASE_DURATION_SEC - lengthFactor * 4.0) / SPEED_MULTIPLIER) * 1000;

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
        spawnDanmaku(data.user, data.msg);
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
