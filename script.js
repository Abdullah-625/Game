const sliceColors = [
  "#2563eb", "#7c3aed", "#db2777",
  "#ea580c", "#d97706", "#16a34a",
  "#0d9488", "#0284c7", "#4f46e5"
];

let allFriends = [];
let wheelFriends = [];
let shuffledCards = [];
let targetFriend = null;
let currentAngle = 0;
let isSpinning = false;
let gameActive = false;
let attempts = 0;
let score = 0;
const maxSlices = 9;
let maxAttempts = maxSlices; // বন্ধু ৯ জনের কম হলে কমে যায়

// "balanced" = গেমের মতো নিয়ন্ত্রিত ভাগ্য, "random" = পুরোপুরি র‍্যান্ডম কার্ড
const CARD_MODE = "balanced";
const STORE_KEY = "friendWheelHistory";
let memory = loadMemory();
let winAttempt = 0;
let decoys = [];

function loadMemory() {
  const empty = { round: 0, picked: {}, shown: {}, bag: [] };
  try { return { ...empty, ...JSON.parse(localStorage.getItem(STORE_KEY)) }; }
  catch { return empty; }
}

function saveMemory() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(memory)); } catch {}
}

// যে যত বেশি রাউন্ড ধরে আসেনি, তার সম্ভাবনা তত বেশি। পরপর দুইবার কেউ আসে না।
function pickTarget() {
  const n = allFriends.length;
  const wait = f => memory.round - (memory.picked[f.name] ?? memory.round - n);
  // অনেকক্ষণ বাদ পড়া কেউ থাকলে তাকে নিশ্চিতভাবে আনা হয়
  const overdue = allFriends.filter(f => wait(f) >= 2 * n);
  const pool = overdue.length ? overdue : allFriends;
  const weights = pool.map(f => Math.max(0, wait(f) - 1) ** 2);
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  const index = weights.findIndex(w => (r -= w) < 0);
  return index >= 0 ? pool[index] : shuffle(pool)[0];
}

// হুইলের বাকি ঘরে অগ্রাধিকার পায় যারা অনেকক্ষণ হুইলে ছিল না
function buildWheel(target) {
  const others = shuffle(allFriends.filter(f => f !== target))
    .sort((a, b) => (memory.shown[a.name] ?? -1) - (memory.shown[b.name] ?? -1))
    .slice(0, maxAttempts - 1);
  return shuffle([target, ...others]);
}

// কততম কার্ডে বন্ধু মিলবে তা একটি "থলে" থেকে তোলা হয় (shuffle bag)
function drawWinAttempt() {
  const cap = Math.max(2, Math.ceil(maxAttempts * 0.75)); // ৯ কার্ডে সর্বোচ্চ ৭ম চেষ্টা
  memory.bag = memory.bag.filter(v => v <= cap);
  if (memory.bag.length === 0) {
    const values = [];
    for (let k = 1; k <= cap; k++) {
      values.push(k);
      if (k > 1 && k < cap) values.push(k); // মাঝের ফলাফল বেশি ঘন ঘন
    }
    memory.bag = shuffle(values);
  }
  return memory.bag.pop();
}

function calculateWinScore(attemptNumber) {
  // শেষ কার্ডটি নিশ্চিত উত্তর, তাই শেষ চেষ্টায় ০ পয়েন্ট
  if (attemptNumber >= maxAttempts) return 0;
  return Math.max(0, 100 - (attemptNumber - 1) * 10);
}

function shuffle(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function normalizeImagePath(rawImg) {
  const cleaned = rawImg.trim();
  if (!cleaned) return "";
  if (/^(https?:|data:)/i.test(cleaned)) return cleaned;
  return `./${cleaned.replace(/^(\.\/|\/)+/, "")}`;
}

function getFallbackImg(name) {
  return `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(name)}`;
}

function splitCSVLine(line, separator) {
  const fields = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { field += '"'; i++; }
      else if (quoted) quoted = false;
      else if (!field.trim()) { field = ""; quoted = true; }
      else field += ch;
    } else if (ch === separator && !quoted) {
      fields.push(field.trim());
      field = "";
    } else {
      field += ch;
    }
  }
  fields.push(field.trim());
  return fields;
}

function parseCSVText(csvText) {
  // Remove UTF-8 BOM if Excel/Notepad added one
  const lines = csvText.replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  // Detect comma, semicolon, or tab once, from the first line
  const separator = ["\t", ";", ","].find(sep => lines[0].includes(sep)) || ",";
  const seen = new Set();
  const parsed = [];
  lines.forEach((line, index) => {
    const [name, rawImg = ""] = splitCSVLine(line, separator);
    if (!name || (index === 0 && name.toLowerCase() === "name")) return;
    const key = name.normalize("NFC").toLowerCase();
    if (seen.has(key)) return; // একই নাম দুইবার নয়
    seen.add(key);
    parsed.push({ name, img: normalizeImagePath(rawImg) });
  });
  return parsed;
}

function createFriendImage(friend) {
  const img = document.createElement("img");
  const fallback = getFallbackImg(friend.name);
  img.alt = friend.name;
  img.onerror = () => { img.onerror = null; img.src = fallback; };
  img.src = friend.img || fallback;
  return img;
}

function createDiv(className, text) {
  const el = document.createElement("div");
  el.className = className;
  el.textContent = text;
  return el;
}

function n2bn(num) {
  return String(num).replace(/\d/g, d => "০১২৩৪৫৬৭৮৯"[d]);
}

async function loadCSVFile() {
  const statusNote = document.getElementById("csvStatus");
  try {
    const response = await fetch("./friends.csv", { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} — friends.csv পাওয়া যায়নি`);
    }
    const rawCSV = await response.text();
    const parsed = parseCSVText(rawCSV);

    if (parsed.length < 2) {
      throw new Error("friends.csv-তে অন্তত ২টি আলাদা নাম লাগবে (name,image.jpg)");
    }

    allFriends = parsed;
    maxAttempts = Math.min(maxSlices, allFriends.length);
    const n = n2bn(maxAttempts);
    document.getElementById("maxCount").textContent = maxAttempts;
    const cap = Math.max(2, Math.ceil(maxAttempts * 0.75));
    document.getElementById("rules").textContent = CARD_MODE === "balanced"
      ? `১ম চেষ্টায় ১০০ পয়েন্ট — প্রতি অতিরিক্ত চেষ্টায় ১০ কমে, ${n2bn(cap)} নম্বর চেষ্টার মধ্যে বন্ধু মিলবেই`
      : `১ম চেষ্টায় ১০০ পয়েন্ট — প্রতি অতিরিক্ত চেষ্টায় ১০ কমে, শেষ (${n} নম্বর) চেষ্টায় ০ পয়েন্ট`;
    statusNote.innerHTML = `<strong>friends.csv</strong> থেকে <strong>${allFriends.length} জন</strong> বন্ধুর নাম লোড হয়েছে`;
    resetRound();
  } catch (err) {
    const hint = location.protocol === "file:" ? " — ফাইলটি সরাসরি না খুলে লোকাল সার্ভার দিয়ে চালান" : "";
    statusNote.textContent = `⚠️ ত্রুটি: ${err.message}${hint}`;
    document.getElementById("spinBtn").disabled = true;
  }
}

function renderWheelResult(friend, spinningText = null) {
  const box = document.getElementById("wheelResult");
  if (spinningText || !friend) {
    box.replaceChildren(createDiv("wheel-result-hint", spinningText || "হুইল থামার পর নির্বাচিত বন্ধুর ছবি এখানে দেখাবে"));
    return;
  }
  box.replaceChildren(createFriendImage(friend), createDiv("wheel-result-name", friend.name));
}

function drawWheel() {
  const canvas = document.getElementById("wheelCanvas");
  if (!canvas || !canvas.getContext || wheelFriends.length === 0) return;
  const ctx = canvas.getContext("2d");
  const size = canvas.width;
  const center = size / 2;
  const radius = center - 6;
  const sliceAngle = (2 * Math.PI) / wheelFriends.length;

  ctx.clearRect(0, 0, size, size);

  wheelFriends.forEach((friend, i) => {
    const startAngle = currentAngle + i * sliceAngle;
    const endAngle = startAngle + sliceAngle;

    ctx.beginPath();
    ctx.moveTo(center, center);
    ctx.arc(center, center, radius, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = sliceColors[i % sliceColors.length];
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#0f172a";
    ctx.stroke();

    ctx.save();
    ctx.translate(center, center);
    ctx.rotate(startAngle + sliceAngle / 2);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 14px system-ui, sans-serif";
    const label = friend.name.length > 14 ? friend.name.slice(0, 13) + "…" : friend.name;
    ctx.fillText(label, radius - 14, 5);
    ctx.restore();
  });

  ctx.beginPath();
  ctx.arc(center, center, 18, 0, 2 * Math.PI);
  ctx.fillStyle = "#0f172a";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#fde047";
  ctx.stroke();
}

function spinWheel() {
  if (isSpinning || gameActive || wheelFriends.length === 0) return;
  isSpinning = true;
  gameActive = false;
  attempts = 0;
  score = 0;
  updateStats();

  document.getElementById("spinBtn").disabled = true;
  document.getElementById("resetBtn").disabled = true;
  document.getElementById("grid").classList.add("locked");
  document.getElementById("targetNameDisplay").textContent = "হুইল ঘুরছে...";
  renderWheelResult(null, "হুইল ঘুরছে, নাম নির্ধারিত হচ্ছে...");

  const statusEl = document.getElementById("status");
  statusEl.style.color = "#93c5fd";
  statusEl.textContent = "অপেক্ষা করুন, নাম নির্বাচন হচ্ছে...";

  memory.round++;
  targetFriend = pickTarget();
  wheelFriends = buildWheel(targetFriend);
  memory.picked[targetFriend.name] = memory.round;
  wheelFriends.forEach(f => { memory.shown[f.name] = memory.round; });
  winAttempt = CARD_MODE === "balanced" ? drawWinAttempt() : 0;
  saveMemory();
  renderCards(null);

  // হুইল যেন বাছাই করা নামের ঘরেই থামে
  const full = 2 * Math.PI;
  const slice = full / wheelFriends.length;
  const spot = wheelFriends.indexOf(targetFriend) + 0.1 + Math.random() * 0.8;
  const startAngle = currentAngle;
  const offset = (((3 * Math.PI) / 2 - spot * slice - startAngle) % full + full) % full;
  const targetAngle = startAngle + (5 + Math.floor(Math.random() * 3)) * full + offset;
  const duration = 3500;
  const startTime = performance.now();

  function animate(now) {
    const elapsed = now - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const easeOut = 1 - Math.pow(1 - progress, 3);

    currentAngle = startAngle + (targetAngle - startAngle) * easeOut;
    drawWheel();

    if (progress < 1) {
      requestAnimationFrame(animate);
    } else {
      isSpinning = false;
      currentAngle = currentAngle % (2 * Math.PI);
      determineWinnerFromWheel();
    }
  }

  requestAnimationFrame(animate);
}

function determineWinnerFromWheel() {
  renderWheelResult(targetFriend);

  document.getElementById("targetNameDisplay").textContent = targetFriend.name;
  const statusEl = document.getElementById("status");
  statusEl.style.color = "#fde047";
  statusEl.textContent = `এবার নিচের কার্ডগুলো থেকে "${targetFriend.name}"-কে খুঁজে বের করুন!`;

  shuffledCards = shuffle(wheelFriends);
  decoys = shuffle(wheelFriends.filter(f => f !== targetFriend));
  renderCards(targetFriend);
  document.getElementById("grid").classList.remove("locked");
  document.getElementById("resetBtn").disabled = false;
  gameActive = true; // রাউন্ড শেষ না হওয়া পর্যন্ত স্পিন বন্ধ
}

function updateStats() {
  document.getElementById("attemptCount").textContent = attempts;
  document.getElementById("remainingCount").textContent = maxAttempts - attempts;
  document.getElementById("scoreCount").textContent = score;
}

function renderCards(target) {
  const grid = document.getElementById("grid");
  grid.replaceChildren();

  shuffledCards.forEach((item, index) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "card";
    card.disabled = !target;
    card.setAttribute("aria-label", `কার্ড ${n2bn(index + 1)}`);

    const inner = document.createElement("span");
    inner.className = "card-inner";
    const front = createDiv("face front", "?");
    const back = createDiv("face back", "");
    inner.append(front, back);
    card.append(inner);

    card.addEventListener("click", () => {
      if (!gameActive || card.classList.contains("flipped")) return;

      card.classList.add("flipped");
      attempts++;

      let shown = item;
      if (target && CARD_MODE === "balanced") {
        shown = attempts === winAttempt ? target : decoys.pop();
      }
      const isTarget = shown === target;
      back.classList.add(isTarget ? "win" : "lose");
      back.append(
        createFriendImage(shown),
        createDiv("name", shown.name),
        createDiv("badge", isTarget ? "পাওয়া গেছে!" : "ভুল বন্ধু")
      );
      card.setAttribute("aria-label", shown.name);

      const statusEl = document.getElementById("status");

      if (isTarget) {
        score = calculateWinScore(attempts);
        statusEl.style.color = "#4ade80";
        statusEl.textContent = `অভিনন্দন! ${n2bn(attempts)} নম্বর চেষ্টায় "${target.name}"-কে পেয়েছেন — স্কোর: ${n2bn(score)}!`;
        endRound();
        recordWin(score);
      } else {
        playTones([220]);
        statusEl.style.color = "#fbbf24";
        statusEl.textContent = `এটি "${shown.name}"। আপনাকে খুঁজতে হবে "${target.name}"-কে!`;
      }
      updateStats();
    });

    grid.appendChild(card);
  });
}

function endRound() {
  gameActive = false;
  document.getElementById("spinBtn").disabled = false;
  document.querySelectorAll("#grid .card").forEach(c => { c.disabled = true; });
}

function resetRound() {
  if (isSpinning || allFriends.length === 0) return;
  gameActive = false;
  targetFriend = null;
  attempts = 0;
  score = 0;
  updateStats();

  wheelFriends = shuffle(allFriends).slice(0, maxAttempts);
  shuffledCards = shuffle(wheelFriends);

  renderWheelResult(null);
  document.getElementById("targetNameDisplay").textContent = "আগে হুইল ঘোরান...";
  const statusEl = document.getElementById("status");
  statusEl.style.color = "#93c5fd";
  statusEl.textContent = "ধাপ ১-এ হুইল ঘোরানোর পর কার্ডগুলো আনলক হবে।";

  document.getElementById("grid").classList.add("locked");
  document.getElementById("spinBtn").disabled = false;

  drawWheel();
  renderCards(null);
}

window.addEventListener("DOMContentLoaded", loadCSVFile);


// ---------- স্কোরবোর্ড, শব্দ ও উদযাপন ----------
const BOARD_KEY = "friendWheelBoard";
let board = { rounds: 0, total: 0, best: 0, muted: false };
try { board = { ...board, ...JSON.parse(localStorage.getItem(BOARD_KEY)) }; } catch {}
let audio = null;

function saveBoard() {
  try { localStorage.setItem(BOARD_KEY, JSON.stringify(board)); } catch {}
}

function showBoard() {
  document.getElementById("totalRounds").textContent = n2bn(board.rounds);
  document.getElementById("totalScore").textContent = n2bn(board.total);
  document.getElementById("bestScore").textContent = n2bn(board.best);
  document.getElementById("soundBtn").textContent = board.muted ? "🔇 শব্দ বন্ধ" : "🔊 শব্দ চালু";
}

function playTones(notes) {
  if (board.muted) return;
  try {
    audio = audio || new AudioContext();
    audio.resume();
    notes.forEach((freq, i) => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const start = audio.currentTime + i * 0.12;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.12, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.15);
      osc.connect(gain).connect(audio.destination);
      osc.start(start);
      osc.stop(start + 0.15);
    });
  } catch {}
}

function launchConfetti() {
  for (let i = 0; i < 60; i++) {
    const piece = document.createElement("div");
    piece.className = "confetti";
    piece.style.left = `${Math.random() * 100}vw`;
    piece.style.background = sliceColors[i % sliceColors.length];
    piece.style.animationDelay = `${Math.random() * 0.5}s`;
    document.body.appendChild(piece);
    setTimeout(() => piece.remove(), 2600);
  }
}

function recordWin(points) {
  board.rounds++;
  board.total += points;
  board.best = Math.max(board.best, points);
  saveBoard();
  showBoard();
  playTones([523, 659, 784, 1047]);
  launchConfetti();
}

document.getElementById("soundBtn").addEventListener("click", () => {
  board.muted = !board.muted;
  saveBoard();
  showBoard();
});
document.getElementById("clearBtn").addEventListener("click", () => {
  if (!confirm("সব স্কোর মুছে ফেলবেন?")) return;
  board = { ...board, rounds: 0, total: 0, best: 0 };
  saveBoard();
  showBoard();
});
showBoard();
