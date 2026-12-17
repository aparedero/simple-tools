const MODE_KEY = "simple-tools:timer-mode";
const SIZE_KEY = "simple-tools:timer-size";
const MUTE_KEY = "simple-tools:timer-muted";
const HOUR = 3600;
// How many hours each disc stands for, by timer length: keeps the dial at 6 discs or fewer.
const DISC_SPAN_RULES = [
  { upToHours: 6, spanHours: 1 },
  { upToHours: 12, spanHours: 2 },
  { upToHours: 24, spanHours: 4 },
];
const OUTER_RADIUS = 68;
const INNER_RADIUS = 16;
const MAX_RING_WIDTH = 14;
const MAX_LABEL_SIZE = 4.5;
const LABEL_SIZE_RATIO = 0.36; // of the ring width, leaving room for the pill border
// One distinct hue per hour so stacked discs stay easy to tell apart.
const LAYER_COLORS = ["#ff5700", "#fecc01", "#0796a3", "#ae3c7c", "#4650f3", "#8fd14f"];
const LABEL_GRACE_SECONDS = 60; // labels outlive the start of their disc by one minute
const LABEL_OFFSET_X = 1.5;
const LABEL_PADDING = 3;
const LABEL_CHAR_WIDTH = 0.7; // bold digits are wider than the regular-weight estimate
const LABEL_HEIGHT_RATIO = 1.6;
const RIM_TICK_LENGTH = 2.5;
const RIM_TICKS_PER_DISC = 12;
const LABELS_PER_LAP = 12;
const SVG_TICK_COUNT = 60;
// Virtual clock so the countdown can be sped up from the settings to try the UI quickly.
const clock = { speed: 1, realOrigin: Date.now(), virtualOrigin: Date.now() };
const now = () => clock.virtualOrigin + (Date.now() - clock.realOrigin) * clock.speed;

function setSpeed(speed) {
  clock.virtualOrigin = now(); // keep the current instant so a running countdown doesn't jump
  clock.realOrigin = Date.now();
  clock.speed = speed;
}

const dial = { layers: 1, spanSeconds: HOUR, ringWidth: MAX_RING_WIDTH };
const DEFAULT_SECONDS = HOUR;
const BEEP_PERIOD_MS = 1000;
const STATE_ICON_MS = 1000;
const MIN_LEFT_MS = 1000;
const MAX_SECONDS = 24 * HOUR;
const UNITS = { h: HOUR, m: 60, s: 1 };

const $ = (id) => document.getElementById(id);
const display = $("display");
const state = { total: DEFAULT_SECONDS, endsAt: null, remainingMs: DEFAULT_SECONDS * 1000 };
let tickHandle = null;
let beepHandle = null;
let flashHandle = null;
let audio = null;
let muted = localStorage.getItem(MUTE_KEY) === "1";

function readDuration() {
  const seconds = Object.entries(UNITS).reduce(
    (sum, [id, factor]) => sum + Math.max(0, Math.floor(Number($(id).value) || 0)) * factor, 0);
  if (seconds <= MAX_SECONDS) return seconds;
  writeDuration(MAX_SECONDS);
  return MAX_SECONDS;
}

function writeDuration(seconds) {
  let rest = seconds;
  for (const [id, factor] of Object.entries(UNITS)) {
    $(id).value = Math.floor(rest / factor);
    rest %= factor;
  }
}

function format(ms) {
  const total = Math.ceil(ms / 1000);
  const days = Math.floor(total / 86400);
  const pad = (n) => String(n).padStart(2, "0");
  const clock = [Math.floor(total / 3600) % 24, Math.floor(total / 60) % 60, total % 60]
    .map(pad).join(":");
  return days ? `${days}d ${clock}` : clock;
}

function render() {
  const ms = Math.max(0, state.endsAt ? state.endsAt - now() : state.remainingMs);
  const text = format(ms);
  $("digital").textContent = text;
  document.title = state.endsAt ? `${text} · Timer` : "Timer";

  document.querySelectorAll(".wedge").forEach((wedge, layer) => {
    const hoursLeft = ms / 1000 / dial.spanSeconds - layer;
    const fraction = Math.min(Math.max(hoursLeft, 0), 1);
    wedge.setAttribute("d", wedgePath(fraction, layerRadius(layer)));
  });
  document.querySelectorAll("[data-until]").forEach((mark) => {
    mark.classList.toggle("elapsed", ms / 1000 <= Number(mark.dataset.until));
  });
  return ms;
}

// Sector from 12 o'clock clockwise.
function wedgePath(fraction, radius) {
  if (fraction <= 0) return "";
  const angle = Math.min(fraction, 0.99999) * 2 * Math.PI;
  const x = radius * Math.sin(angle);
  const y = -radius * Math.cos(angle);
  const large = angle > Math.PI ? 1 : 0;
  return `M0 0 L0 ${-radius} A${radius} ${radius} 0 ${large} 1 ${x} ${y}Z`;
}

function tick() {
  if (render() === 0) finish();
}

function start() {
  stopAlarm();
  if (state.remainingMs <= 0) state.remainingMs = state.total * 1000;
  state.endsAt = now() + state.remainingMs;
  tickHandle = setInterval(tick, 250);
  audio ??= new AudioContext(); // created on user gesture so browsers allow sound
  audio.resume();
  setRunning(true);
  render();
}

function pause() {
  state.remainingMs = state.endsAt - now();
  state.endsAt = null;
  clearInterval(tickHandle);
  setRunning(false);
  render();
}

function reset() {
  stopAlarm();
  clearInterval(tickHandle);
  state.total = readDuration() || DEFAULT_SECONDS;
  state.remainingMs = state.total * 1000;
  state.endsAt = null;
  setRunning(false);
  buildDial();
  render();
}

// Shifts the total and the time left together, so "+15m" on a running timer adds 15 minutes.
function adjustDuration(deltaSeconds) {
  if (display.classList.contains("ringing") && deltaSeconds < 0) return;
  stopAlarm();
  const leftMs = Math.max(0, state.endsAt ? state.endsAt - now() : state.remainingMs);
  const minDelta = MIN_LEFT_MS - leftMs;
  const maxDelta = (MAX_SECONDS - state.total) * 1000;
  const deltaMs = Math.min(Math.max(deltaSeconds * 1000, minDelta), maxDelta);
  state.total += deltaMs / 1000;
  if (state.endsAt) state.endsAt += deltaMs;
  else state.remainingMs = leftMs + deltaMs;
  writeDuration(state.total);
  buildDial();
  render();
}

// Lets the duration be edited while running: the countdown restarts from the new value.
function applyDuration() {
  if (!state.endsAt) return reset();
  state.total = readDuration() || DEFAULT_SECONDS;
  state.endsAt = now() + state.total * 1000;
  buildDial();
  render();
}

function finish() {
  clearInterval(tickHandle);
  state.endsAt = null;
  state.remainingMs = 0;
  setRunning(false);
  display.classList.add("ringing");
  beep();
  beepHandle = setInterval(beep, BEEP_PERIOD_MS);
}

function stopSound() {
  clearInterval(beepHandle);
  beepHandle = null;
}

function stopAlarm() {
  stopSound();
  display.classList.remove("ringing");
}

function beep() {
  if (muted) return;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = "square";
  osc.frequency.value = 880;
  gain.gain.value = 0.15;
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + 0.2);
}

function setRunning(running) {
  display.classList.toggle("running", running);
  $("start").textContent = running ? "Pause" : "Start";
}

function setView(view) {
  display.dataset.view = view;
  $("mode").textContent = view === "analog" ? "🔢" : "🕐";
  $("mode").setAttribute("aria-label", view === "analog" ? "Show digital" : "Show analog");
  localStorage.setItem(MODE_KEY, view);
}

function setSize(scale) {
  display.style.setProperty("--scale", scale);
  localStorage.setItem(SIZE_KEY, scale);
}

// The outer dial is one disc span (1, 2 or 4 h); each further span gets its own concentric
// disc inside.
function configureDial() {
  const totalHours = state.total / HOUR;
  const rule = DISC_SPAN_RULES.find(({ upToHours }) => totalHours <= upToHours)
    ?? DISC_SPAN_RULES.at(-1);
  dial.spanSeconds = rule.spanHours * HOUR;
  dial.layers = Math.max(1, Math.ceil(state.total / dial.spanSeconds));
  dial.ringWidth = dial.layers > 1
    ? Math.min(MAX_RING_WIDTH, (OUTER_RADIUS - INNER_RADIUS) / (dial.layers - 1))
    : 0;
}

function layerRadius(layer) {
  return OUTER_RADIUS - layer * dial.ringWidth;
}

function polar(radius, degrees) {
  const angle = (degrees * Math.PI) / 180;
  return [radius * Math.sin(angle), -radius * Math.cos(angle)];
}

function buildDial() {
  configureDial();
  const spanMinutes = dial.spanSeconds / 60;
  const tracks = Array.from({ length: dial.layers }, (_, layer) =>
    `<circle class="track" r="${layerRadius(layer)}" style="fill: ${LAYER_COLORS[layer]}"/>`
  ).join("");
  const wedges = Array.from({ length: dial.layers }, (_, layer) =>
    `<path class="wedge" style="fill: ${LAYER_COLORS[layer]}"/>`).join("");
  const ticks = Array.from({ length: SVG_TICK_COUNT }, (_, i) => {
    const major = i % (SVG_TICK_COUNT / LABELS_PER_LAP) === 0;
    const [x1, y1] = polar(major ? 73 : 78, i * 6);
    const [x2, y2] = polar(82, i * 6);
    const [lx, ly] = polar(94, i * 6);
    const label = major ? `<text class="label" x="${lx}" y="${ly}">${i ? (i / 5) * (spanMinutes / LABELS_PER_LAP) : spanMinutes}</text>` : "";
    return `<line class="tick${major ? " major" : ""}" x1="${x1}" y1="${y1}" ` +
      `x2="${x2}" y2="${y2}"/>${label}`;
  }).join("");
  $("dial").innerHTML = tracks + wedges + ticks + rimTicks() + layerLabels();
}

// Inner discs carry 12 marks each so every span reads like a small dial; each
// mark disappears once the time it stands for has run out (data-until, in seconds).
function rimTicks() {
  const marks = [];
  for (let layer = 1; layer < dial.layers; layer++) {
    for (let i = 0; i < RIM_TICKS_PER_DISC; i++) {
      const [x1, y1] = polar(layerRadius(layer), (i * 360) / RIM_TICKS_PER_DISC);
      const [x2, y2] = polar(layerRadius(layer) - RIM_TICK_LENGTH, (i * 360) / RIM_TICKS_PER_DISC);
      marks.push(`<line class="tick layer" data-until="${(layer + i / RIM_TICKS_PER_DISC) * dial.spanSeconds}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
    }
  }
  return marks.join("");
}

// Each inner disc is labelled at 12 o'clock with the minutes it completes, on a pill
// shaded from the disc colour with a black border so it stays legible.
function layerLabels() {
  const size = Math.min(MAX_LABEL_SIZE, dial.ringWidth * LABEL_SIZE_RATIO);
  const spansTotal = state.total / dial.spanSeconds;
  const labels = [];
  if (dial.layers < 2) return ""; // a single span is already read on the outer scale
  for (let layer = 0; layer < dial.layers; layer++) {
    if (layer >= spansTotal) break;
    const text = String(((layer + 1) * dial.spanSeconds) / 60);
    const width = text.length * size * LABEL_CHAR_WIDTH + LABEL_PADDING;
    const height = size * LABEL_HEIGHT_RATIO;
    const y = -(layerRadius(layer) - dial.ringWidth / 2);
    const shade = `color-mix(in srgb, ${LAYER_COLORS[layer]} 55%, black)`;
    labels.push(`<g data-until="${(layer + 1) * dial.spanSeconds - LABEL_GRACE_SECONDS}">` +
      `<rect class="pill" style="fill: ${shade}" x="${LABEL_OFFSET_X}" y="${y - height / 2}" ` +
      `width="${width}" height="${height}" rx="${height / 4}"/>` +
      `<text class="label layer" x="${LABEL_OFFSET_X + width / 2}" y="${y}" ` +
      `style="font-size: ${size}px">${text}</text></g>`);
  }
  return labels.join("");
}

function renderSound() {
  $("sound").textContent = muted ? "🔇" : "🔊";
  $("sound").setAttribute("aria-label", muted ? "Unmute beep" : "Mute beep");
}

const dialog = $("dialog");
// Non-modal so the timer stays visible and reacts live while settings are edited.
$("open-settings").addEventListener("click", () => (dialog.open ? dialog.close() : dialog.show()));
$("close").addEventListener("click", () => dialog.close());

// The centre button stays a blank disc; it only shows the new state briefly after a press.
function togglePlayPause() {
  if (state.endsAt) pause();
  else start();
  display.classList.add("flash");
  clearTimeout(flashHandle);
  flashHandle = setTimeout(() => display.classList.remove("flash"), STATE_ICON_MS);
}

$("start").addEventListener("click", togglePlayPause);
$("analog").addEventListener("click", togglePlayPause);
$("play").addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    togglePlayPause();
  }
});
$("sound").addEventListener("click", () => {
  muted = !muted;
  localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  renderSound();
});
$("speed").addEventListener("change", () => setSpeed(Number($("speed").value)));
$("size").addEventListener("input", () => setSize($("size").value));
document.querySelectorAll("[data-adjust]").forEach((button) =>
  button.addEventListener("click", () => adjustDuration(Number(button.dataset.adjust))));
$("reset").addEventListener("click", reset);
$("restore").addEventListener("click", () => {
  writeDuration(DEFAULT_SECONDS);
  reset();
});
$("alarm-reset").addEventListener("click", reset);
$("stop-sound").addEventListener("click", stopSound);
$("settings").addEventListener("input", applyDuration);
$("settings").addEventListener("submit", (event) => event.preventDefault());
$("mode").addEventListener("click", () =>
  setView(display.dataset.view === "analog" ? "digital" : "analog"));

renderSound();
$("size").value = localStorage.getItem(SIZE_KEY) || 1;
setSize($("size").value);
writeDuration(DEFAULT_SECONDS);
setView(localStorage.getItem(MODE_KEY) || "analog");
reset();
