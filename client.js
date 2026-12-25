// -------------------------------------------------------------
// Bilibili Danmaku (Bullet Chat) Client Engine
// -------------------------------------------------------------

const container = document.getElementById('danmaku-container');
const statusText = document.getElementById('status-text');
const pulseDot = document.querySelector('.pulse-dot');
const testBtn = document.getElementById('test-btn');
const controlOverlay = document.getElementById('control-overlay');

// Check URL parameters for transparent mode (OBS stream source support)
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get('transparent') === 'true' || urlParams.get('obs') === 'true') {
  document.body.classList.add('transparent');
  controlOverlay.style.display = 'none'; // Hide controls completely in OBS
}

// Generate beautiful, highly visible HSL colors for usernames
function getRandomTwitchColor(username) {
  let hash = 0;
  for (let i = 0; i < username.length; i++) {
    hash = username.charCodeAt(i) + ((hash << 5) - hash);
  }
  // Keep saturation and lightness high so colors pop on dark backgrounds
  const h = Math.abs(hash % 360);
  return `hsl(${h}, 95%, 65%)`;
}

// Danmaku Lane Management (avoids text overlapping)
const LANE_HEIGHT = 42; // Height of each text lane in pixels
let totalLanes = 10;
const laneOccupancy = []; // Stores timestamp when the lane will have enough space

function updateLanesCount() {
  const containerHeight = container.clientHeight || window.innerHeight * 0.8;
  totalLanes = Math.floor(containerHeight / LANE_HEIGHT);
  // Ensure we have at least a few lanes
  totalLanes = Math.max(3, totalLanes);
  
  // Re-initialize lane array if needed
  while (laneOccupancy.length < totalLanes) {
    laneOccupancy.push(0);
  }
}
window.addEventListener('resize', updateLanesCount);
updateLanesCount();

/**
 * Finds the best vertical lane for the incoming message
 * @param {number} speedPxPerMs - Speed of the new danmaku
 * @returns {number} The selected lane index
 */
function allocateLane(speedPxPerMs) {
  const now = Date.now();
  const screenWidth = window.innerWidth;

  // 1. Try to find an completely empty lane first
  for (let i = 0; i < totalLanes; i++) {
    if (laneOccupancy[i] < now) {
      // Lane is totally clear!
      // Estimate when the message's tail will cross the right side of the screen
      // Let's assume a safe tail clearance time (e.g. 2.5 seconds or based on text length)
      laneOccupancy[i] = now + 2500; 
      return i;
    }
  }

  // 2. If all lanes are active, pick the one that clears the earliest
  let earliestLane = 0;
  let minTime = Infinity;
  for (let i = 0; i < totalLanes; i++) {
    if (laneOccupancy[i] < minTime) {
      minTime = laneOccupancy[i];
      earliestLane = i;
    }
  }

  // Set new clearance time for the selected lane
  laneOccupancy[earliestLane] = Math.max(laneOccupancy[earliestLane], now) + 2000;
  return earliestLane;
}

/**
 * Spawns a floating danmaku text element
 */
function spawnDanmaku(user, msg) {
  const danmaku = document.createElement('div');
  danmaku.className = 'danmaku-item';
  
  const userSpan = document.createElement('span');
  userSpan.className = 'user';
  userSpan.style.color = getRandomTwitchColor(user);
  userSpan.textContent = user;

  const textNode = document.createTextNode(`: ${msg}`);
  
  danmaku.appendChild(userSpan);
  danmaku.appendChild(textNode);
  container.appendChild(danmaku);

  // Measure content size
  const textWidth = danmaku.getBoundingClientRect().width || (msg.length * 15 + 100);
  const screenWidth = window.innerWidth;
  
  // --- Adjust this single variable to change global speed ---
  const speedMultiplier = 1.25; // >1 is faster, <1 is slower
  
  // Dynamic speed based on text length (longer text moves slightly faster to clear screen)
  const baseDuration = 20.0; // Seconds to cross the screen natively
  const lengthFactor = Math.min(msg.length / 50, 1.5);
  const duration = Math.max(12.0, baseDuration - lengthFactor * 4.0) / speedMultiplier; 
  
  const speedPxPerMs = (screenWidth + textWidth) / (duration * 1000);
  
  // Allocate lane
  const laneIndex = allocateLane(speedPxPerMs);
  const topPosition = laneIndex * LANE_HEIGHT + 10;
  
  danmaku.style.top = `${topPosition}px`;

  // Use hardware accelerated css animations for maximum performance
  danmaku.style.transform = `translate3d(${screenWidth}px, 0, 0)`;
  
  // Direct JS Web Animations API for precise cleanup lifecycle
  const animation = danmaku.animate([
    { transform: `translate3d(${screenWidth}px, 0, 0)` },
    { transform: `translate3d(-${textWidth}px, 0, 0)` }
  ], {
    duration: duration * 1000,
    easing: 'linear',
    fill: 'forwards'
  });

  // Automatically remove element from DOM once it slides off screen
  animation.onfinish = () => {
    danmaku.remove();
  };
}

// Setup WebSocket connection
let socket;
function connectWebSocket() {
  const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${wsProtocol}//${window.location.host}/ws`;

  statusText.textContent = "Connecting...";
  pulseDot.classList.remove('connected');

  socket = new WebSocket(wsUrl);

  socket.onopen = () => {
    statusText.textContent = "Connected to Stream";
    pulseDot.classList.add('connected');
    console.log("Connected to local Twitch relayer");
  };

  socket.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data.user && data.msg) {
        spawnDanmaku(data.user, data.msg);
      }
    } catch (err) {
      console.error("Error reading WebSocket payload:", err);
    }
  };

  socket.onclose = () => {
    statusText.textContent = "Reconnecting...";
    pulseDot.classList.remove('connected');
    console.log("Socket closed. Retrying in 3 seconds...");
    setTimeout(connectWebSocket, 3000);
  };

  socket.onerror = (err) => {
    console.error("Socket error:", err);
    socket.close();
  };
}

// Initial connection
connectWebSocket();

// Simulation Mode (Test Button)
const SIMULATED_USERS = [
  'Ninja', 'Shroud', 'xQc', 'Pokimane', 'Lirik', 'Asmongold', 'Summit1g', 
  'KaiCenat', 'Ibai', 'Amouranth', 'GamerPro99', 'TwitchChatLover'
];
const SIMULATED_MESSAGES = [
  'POGGERS!!!', 'Wow, that play was absolutely insane!', 'KEKW', 'LULW is this real life?',
  'GG WP!', 'Can we get some hype in the chat?! 🚀🚀🚀', 'Hello from the browser overlay!',
  'bilibili style chat is extremely satisfying to watch.', 'danmaku rules!',
  'Is the stream lagging or is it just me?', 'No way, he actually did it!', 'pog!',
  'EZ Clap', 'this is so clean! 🔥', 'catJAM', 'monkaW'
];

testBtn.addEventListener('click', () => {
  const randomUser = SIMULATED_USERS[Math.floor(Math.random() * SIMULATED_USERS.length)];
  const randomMsg = SIMULATED_MESSAGES[Math.floor(Math.random() * SIMULATED_MESSAGES.length)];
  spawnDanmaku(randomUser, randomMsg);
});
