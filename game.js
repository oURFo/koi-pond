"use strict";

const ui = Object.fromEntries([...document.querySelectorAll("[id]")].map(el => [el.id, el]));
const ctx = ui.pond.getContext("2d");
const keys = new Set();
const TAU = Math.PI * 2;
const center = { x: 480, y: 288 };
const pond = { rx: 423, ry: 228 };
const random = (min, max) => min + Math.random() * (max - min);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const palettes = [
  ["#fff0d8", "#de633d"], ["#f6bb66", "#a84c31"],
  ["#ece5c6", "#555868"], ["#ed8262", "#813b40"],
  ["#f7eadb", "#d28c35"]
];

let state = "home";
let pausedFrom = "playing";
let lessonStep = 0;
let lessonPushed = false;
const marker = { x: 395, y: 288 };
let fish, player, food, visitors, throwEvent, effects;
let elapsed, nextFeed, nextVisitor, eaten, day, noticeUntil, best = 0;
let touch = null;
try { best = Number(localStorage.getItem("koi-pond-best")) || 0; } catch {}

function makeFish(x, y, isPlayer = false) {
  return {
    x, y, a: random(0, TAU), vx: 0, vy: 0, hp: 100, dash: 0, cooldown: 0,
    da: 0, flash: 0, effort: 0, aim: 0, windup: 0, reacted: 0, tried: false,
    roam: random(0, TAU), turn: random(.4, 2), tail: random(0, TAU),
    palette: isPlayer ? ["#fff4dd", "#ef542f"] : palettes[Math.floor(random(0, palettes.length))],
    isPlayer
  };
}

function spawnFish() {
  let x, y;
  for (let attempt = 0; attempt < 24; attempt++) {
    const a = random(0, TAU);
    const r = random(.64, .92);
    x = center.x + Math.cos(a) * pond.rx * r;
    y = center.y + Math.sin(a) * pond.ry * r;
    if (fish.every(f => Math.hypot(f.x - x, f.y - y) > 26)) break;
  }
  fish.push(makeFish(x, y));
}

function reset() {
  elapsed = eaten = noticeUntil = 0;
  day = 1;
  nextFeed = 4;
  nextVisitor = 2;
  player = makeFish(480, 320, true);
  player.a = -Math.PI / 2;
  fish = [player];
  food = [];
  visitors = [{ a: 3.8, speed: .16, color: "#e5aa62" }, { a: .42, speed: -.12, color: "#d0917b" }];
  throwEvent = null;
  effects = [];
  clearControls();
  while (fish.length < 11) spawnFish();
}

function formatTime(seconds) {
  const whole = Math.floor(seconds);
  return Math.floor(whole / 30) + " 天 " + whole % 30 + " 秒";
}

function clearControls() {
  keys.clear();
  const pointerId = touch?.id;
  touch = null;
  ui.stick.firstElementChild.style.transform = "";
  if (pointerId !== undefined && ui.stick.hasPointerCapture(pointerId)) {
    ui.stick.releasePointerCapture(pointerId);
  }
}

function setState(next) {
  if (next === "paused") pausedFrom = state;
  state = next;
  const active = isActive();
  const inGame = active || next === "paused";
  ui.overlay.hidden = active;
  ui.stats.hidden = !inGame;
  ui.controls.hidden = !inGame;
  ui.pause.hidden = !active;
  ui.stage.classList.toggle("solo", !inGame);
  ui.stage.hidden = next === "home";
  ui.gameHeader.hidden = next === "home";
  ui.home.hidden = next !== "home";
  ui.pauseScreen.hidden = next !== "paused";
  ui.results.hidden = next !== "over";
  ui.lessonDone.hidden = next !== "lessonDone";
  ui.lesson.hidden = next !== "tutorial";
  if (!active) clearControls();
  if (next === "home") ui.homeBest.textContent = best ? "本機最佳 " + formatTime(best) : "";
  if (next === "over") {
    const record = elapsed > best;
    best = Math.max(best, elapsed);
    try { localStorage.setItem("koi-pond-best", String(best)); } catch {}
    ui.resultNote.textContent = record ? "刷新本機最佳紀錄" : "你的錦鯉游到了第 " + day + " 天";
    ui.survived.textContent = formatTime(elapsed);
    ui.pelletsEaten.textContent = eaten + " 顆";
    ui.resultBest.textContent = formatTime(best);
  }
  updateHud();
}

function isActive() {
  return state === "playing" || state === "tutorial";
}

function startSurvival() {
  reset();
  setState("playing");
}

function startLesson(stepNumber) {
  lessonStep = stepNumber;
  lessonPushed = false;
  reset();
  visitors = [];
  if (lessonStep === 1) {
    fish = [player];
    Object.assign(player, { x: 282, y: 288, a: 0 });
    ui.lessonTitle.textContent = "1 / 2　游向圓圈";
    ui.lessonHint.textContent = "用方向鍵、WASD 或觸控搖桿，游進水中的金色圓圈。";
  } else {
    Object.assign(player, { x: 394, y: 288, a: 0 });
    fish = [player, makeFish(434, 282), makeFish(448, 295), makeFish(461, 285)];
    food = [{ x: 501, y: 288, expires: Infinity }];
    ui.lessonTitle.textContent = "2 / 2　衝開魚群，吃到飼料";
    ui.lessonHint.textContent = "朝右方飼料按 Shift 或點「衝刺」。看魚往兩側讓開，再讓魚嘴碰到飼料。";
  }
  setState("tutorial");
}

function movement() {
  const x = Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft"));
  const y = Number(keys.has("s") || keys.has("arrowdown")) - Number(keys.has("w") || keys.has("arrowup"));
  return x || y ? { x, y } : touch ?? { x: 0, y: 0 };
}

function burst(f, angle) {
  if (f.dash > 0 || f.cooldown > 0 || f.hp < 10) return;
  f.hp -= 10;
  f.windup = 0;
  f.da = f.a = angle;
  f.dash = .25;
  effects.push({ x: f.x, y: f.y, t: .5, max: .5, color: "#ebfff4" });
  if (state === "tutorial" && f.isPlayer && lessonStep === 2) {
    ui.lessonHint.textContent = "衝刺消耗 10 點體力。讓魚嘴碰到右方的飼料，就能回復體力。";
  }
}

function playerBurst() {
  if (!isActive()) return;
  const { x, y } = movement();
  burst(player, x || y ? Math.atan2(y, x) : player.a);
}

function endBurst(f) {
  f.dash = 0;
  f.cooldown = 1.2;
  f.vx *= .38;
  f.vy *= .38;
}

function bound(f) {
  const rx = pond.rx - 15;
  const ry = pond.ry - 15;
  const nx = (f.x - center.x) / rx;
  const ny = (f.y - center.y) / ry;
  const length = Math.hypot(nx, ny);
  if (length <= 1) return;
  f.x = center.x + nx / length * rx;
  f.y = center.y + ny / length * ry;
  const normal = Math.atan2(ny / ry, nx / rx);
  const outward = f.vx * Math.cos(normal) + f.vy * Math.sin(normal);
  if (f.dash > 0 && outward > 0) endBurst(f);
  if (outward > 0) {
    f.vx -= Math.cos(normal) * outward * (f.dash > 0 ? .38 : 1);
    f.vy -= Math.sin(normal) * outward * (f.dash > 0 ? .38 : 1);
  }
}

function visitorPosition(v) {
  return { x: center.x + Math.cos(v.a) * 452, y: center.y + Math.sin(v.a) * 254 };
}

function updateVisitors(dt) {
  if (elapsed >= nextVisitor) {
    nextVisitor = elapsed + random(4, 8);
    if (visitors.length === 5) visitors.shift();
    visitors.push({ a: random(0, TAU), speed: random(.1, .22) * (Math.random() < .5 ? -1 : 1), color: "#c6bb91" });
  }
  for (const v of visitors) if (throwEvent?.visitor !== v) v.a += v.speed * dt;
  if (elapsed >= nextFeed && !throwEvent) {
    const v = visitors[Math.floor(random(0, visitors.length))];
    const from = visitorPosition(v);
    const distance = random(.2, .62);
    throwEvent = {
      visitor: v, from, x: center.x + Math.cos(v.a) * pond.rx * distance + random(-65, 65),
      y: center.y + Math.sin(v.a) * pond.ry * distance + random(-26, 26), t: 0
    };
    const averageFeedInterval = 5 + 4 * Math.min(day - 1, 9) / 9;
    nextFeed = elapsed + random(averageFeedInterval * 2 / 3, averageFeedInterval * 4 / 3);
    for (const f of fish) {
      f.reacted = elapsed + random(.12, .85);
      f.tried = false;
    }
  }
  if (!throwEvent) return;
  throwEvent.t += dt;
  if (throwEvent.t < 1.05) return;
  const { x, y } = throwEvent;
  const amount = Math.floor(random(8, 13));
  for (let i = 0; i < amount; i++) {
    const angle = random(0, TAU);
    const spread = i < amount - 2 ? random(4, 38) : random(47, 58);
    food.push({ x: x + Math.cos(angle) * spread, y: y + Math.sin(angle) * spread, expires: elapsed + 7 });
  }
  effects.push({ x, y, t: .85, max: .85, color: "#ffe3a5" });
  throwEvent = null;
}

function closestFood(f) {
  let closest = null;
  let min = 390;
  if (throwEvent?.t > .32) {
    const distance = Math.hypot(throwEvent.x - f.x, throwEvent.y - f.y);
    if (distance < min) { closest = throwEvent; min = distance; }
  }
  for (const pellet of food) {
    const distance = Math.hypot(pellet.x - f.x, pellet.y - f.y);
    if (distance < min) { closest = pellet; min = distance; }
  }
  return { closest, distance: min };
}

function control(f, dt) {
  f.cooldown = Math.max(0, f.cooldown - dt);
  f.flash = Math.max(0, f.flash - dt);
  if (f.dash > 0) return { angle: f.da, speed: 420 };
  if (f.isPlayer) {
    const { x, y } = movement();
    return x || y ? { angle: Math.atan2(y, x), speed: 138 } : { angle: f.a, speed: 0 };
  }
  if (state === "tutorial") return { angle: f.a, speed: 0 };

  const { closest, distance } = closestFood(f);
  if (closest && elapsed >= f.reacted) {
    const angle = Math.atan2(closest.y - f.y, closest.x - f.x);
    if (f.windup > 0) {
      f.windup -= dt;
      if (f.windup <= 0) {
        burst(f, angle);
        if (f.dash > 0) return { angle, speed: 420 };
      }
    } else if (closest !== throwEvent && !f.tried && f.cooldown <= 0 && f.hp >= 10 &&
      distance > 29 && distance < 123 && Math.random() < dt * 5) {
      f.tried = true;
      f.windup = random(.13, .37);
    }
    return { angle, speed: f.windup > 0 ? 65 : Math.min(112, 35 + distance * 3) };
  }

  f.windup = 0;
  f.turn -= dt;
  if (f.turn <= 0) {
    f.turn = random(.55, 2.4);
    f.roam += random(-1.4, 1.4);
  }
  const edge = Math.hypot((f.x - center.x) / pond.rx, (f.y - center.y) / pond.ry);
  if (edge > .86) f.roam = Math.atan2(center.y - f.y, center.x - f.x) + .9;
  return { angle: f.roam, speed: 37 };
}

function advance(f, dt) {
  const { angle, speed } = control(f, dt);
  f.effort = speed;
  const turn = Math.atan2(Math.sin(angle - f.a), Math.cos(angle - f.a));
  f.a += f.dash > 0 ? turn : clamp(turn, -dt * 8, dt * 8);
  const blend = 1 - Math.exp(-dt * (f.dash > 0 ? 28 : f.flash > 0 ? 4 : 12));
  f.vx += (Math.cos(f.a) * speed - f.vx) * blend;
  f.vy += (Math.sin(f.a) * speed - f.vy) * blend;
  f.x += f.vx * dt;
  f.y += f.vy * dt;
  f.tail += dt * (f.dash > 0 || f.windup > 0 ? 30 : speed > 0 ? 13 : 5);
  bound(f);
}

function pushAside(dasher, target) {
  const fx = Math.cos(dasher.da), fy = Math.sin(dasher.da);
  const dx = target.x - dasher.x, dy = target.y - dasher.y;
  const forward = dx * fx + dy * fy;
  const side = -dx * fy + dy * fx;
  if (forward < -7 || forward > 30 || Math.abs(side) >= 23) return false;
  if (state === "tutorial" && dasher.isPlayer && lessonStep === 2) lessonPushed = true;
  const sign = side === 0 ? (target.y < center.y ? 1 : -1) : Math.sign(side);
  const shift = (24 - Math.abs(side)) * sign;
  target.x -= fy * shift;
  target.y += fx * shift;
  if (target.dash > 0) endBurst(target);
  target.vx = -fy * 165 * sign + fx * 35;
  target.vy = fx * 165 * sign + fy * 35;
  if (target.flash <= 0) {
    effects.push({ x: target.x, y: target.y, t: .32, max: .32, color: "#e4fcf0" });
    if (target.isPlayer) noticeUntil = elapsed + .85;
  }
  target.flash = .23;
  bound(target);
  return true;
}

function collisions() {
  let pressing = false;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < fish.length; i++) {
      for (let j = i + 1; j < fish.length; j++) {
        const a = fish[i], b = fish[j];
        // Prefer the newer burst when two bursts catch each other from behind.
        if (a.dash > 0 && b.dash > 0 && b.dash > a.dash && pushAside(b, a)) continue;
        if (a.dash > 0 && pushAside(a, b)) continue;
        if (b.dash > 0 && pushAside(b, a)) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const distance = Math.hypot(dx, dy);
        if (distance >= 23 || a.dash > 0 || b.dash > 0) continue;
        const nx = distance > .001 ? dx / distance : 1;
        const ny = distance > .001 ? dy / distance : 0;
        if (a.isPlayer && a.effort && Math.cos(a.a) * nx + Math.sin(a.a) * ny > .3) pressing = true;
        const overlap = (23 - distance) * .5;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;
        const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (closing > 0) {
          a.vx -= nx * closing * .5;
          a.vy -= ny * closing * .5;
          b.vx += nx * closing * .5;
          b.vy += ny * closing * .5;
        }
        bound(a);
        bound(b);
      }
    }
  }
  return pressing;
}

function eatPellets() {
  food = food.filter(pellet => {
    if (pellet.expires <= elapsed) return false;
    let eater = null;
    let nearest = 11;
    for (const f of fish) {
      if (state === "tutorial" && (!f.isPlayer || !lessonPushed)) continue;
      const mouthX = f.x + Math.cos(f.a) * 16;
      const mouthY = f.y + Math.sin(f.a) * 16;
      const distance = Math.hypot(mouthX - pellet.x, mouthY - pellet.y);
      if (distance < nearest) { nearest = distance; eater = f; }
    }
    if (!eater) return true;
    eater.hp = Math.min(100, eater.hp + 12);
    if (eater.isPlayer) eaten++;
    effects.push({ x: pellet.x, y: pellet.y, t: .35, max: .35, color: "#ffe8b1" });
    return false;
  });
}

function update(dt) {
  elapsed += dt;
  if (state === "playing") {
    const newDay = 1 + Math.floor(elapsed / 30);
    if (newDay > day) {
      day = newDay;
      for (let i = 0; i < 2 && fish.length < 41; i++) spawnFish();
    }
    updateVisitors(dt);
  }
  updateVisitors(dt);
  for (const f of fish) advance(f, dt);
  const pressing = collisions();
  for (const f of fish) {
    if (f.dash <= 0) continue;
    f.dash -= dt;
    if (f.dash <= .00001) endBurst(f);
  }
  if (pressing) player.tail += dt * 12;
  if (state === "playing") player.hp = Math.max(0, player.hp - dt * (pressing ? 2.8 : player.effort ? 1.4 : 0.7));
  eatPellets();
  effects = effects.filter(e => (e.t -= dt) > 0);
  if (state === "tutorial") {
    if (lessonStep === 1 && Math.hypot(player.x - marker.x, player.y - marker.y) < 20) startLesson(2);
    if (lessonStep === 2 && eaten > 0) setState("lessonDone");
    if (player.hp < 10 && player.dash <= 0) startLesson(2);
    return;
  }
  if (player.hp <= 0) setState("over");
}

function updateHud() {
  const tutorial = state === "tutorial" || (state === "paused" && pausedFrom === "tutorial");
  ui.timeLabel.textContent = tutorial ? "新手教學" : "池中時間";
  ui.day.textContent = tutorial ? "練習 " + lessonStep : "第 " + day + " 天";
  ui.clock.textContent = tutorial ? "" : String(Math.floor(elapsed % 30)).padStart(2, "0") + " / 30 秒";
  ui.count.textContent = fish.length + " 尾";
  ui.hp.textContent = Math.ceil(player.hp);
  ui.energy.value = player.hp;
  ui.dash.disabled = !isActive() || player.hp < 10 || player.cooldown > 0 || player.dash > 0;
  ui.dash.textContent = player.dash > 0 ? "衝刺中" : player.cooldown > 0 ? player.cooldown.toFixed(1) + " 秒" : "衝刺";
  ui.notice.textContent = state !== "playing" ? "" : elapsed < noticeUntil ? "被衝上來的錦鯉擠開了" :
    throwEvent ? "遊客正在投餵" : food.length ? "飼料已落水" : player.hp < 24 ? "體力偏低" : "";
}

function ellipse(x, y, rx, ry, color, angle = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, TAU);
  ctx.fillStyle = color;
  ctx.fill();
}

function ring(x, y, rx, ry, color, width = 2) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

const background = document.createElement("canvas");
background.width = 960;
background.height = 570;

function drawGround() {
  ctx.fillStyle = "#54775c";
  ctx.fillRect(0, 0, 960, 570);
  for (let i = 0; i < 135; i++) {
    const x = (83 * i + 91) % 960, y = (127 * i + 42) % 570;
    ellipse(x, y, 3 + i % 8, 2 + i % 6, i % 2 ? "#68876a" : "#48694e");
  }
  ellipse(480, 288, 476, 276, "#9c987c");
  ellipse(480, 288, 468, 268, "#d0bf92");
  for (let i = 0; i < 70; i++) {
    const a = i * TAU / 70;
    ellipse(480 + Math.cos(a) * 432, 288 + Math.sin(a) * 237, 18, 11,
      ["#b1a887", "#e1d0aa", "#938e78"][i % 3], a + Math.PI / 2);
  }
  const water = ctx.createLinearGradient(0, 62, 960, 525);
  water.addColorStop(0, "#287c70");
  water.addColorStop(.55, "#1c625c");
  water.addColorStop(1, "#184c49");
  ellipse(480, 288, pond.rx, pond.ry, water);
  ring(480, 288, pond.rx - 5, pond.ry - 5, "#9cbf9c75", 3);

  for (const [x, y, scale] of [[141, 147, 1], [176, 134, .7], [811, 387, 1.14], [783, 416, .65]]) {
    ellipse(x, y + 4, 17 * scale, 11 * scale, "#12382d66");
    ellipse(x, y, 17 * scale, 11 * scale, "#7e9d5a", -.35);
    ellipse(x + 5, y - 3, 5 * scale, 3 * scale, "#d8a6a3");
  }
}

drawGround();
background.getContext("2d").drawImage(ui.pond, 0, 0);

function drawVisitor(v) {
  const { x, y } = visitorPosition(v);
  const throwing = throwEvent?.visitor === v;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(throwing ? Math.atan2(center.y - y, center.x - x) : v.a + Math.sign(v.speed) * Math.PI / 2);
  const step = throwing ? 0 : Math.sin(elapsed * 11 + v.a * 4) * 5;
  ellipse(-step, -5, 8, 4, "#51483d");
  ellipse(step, 5, 8, 4, "#51483d");
  if (throwing) ellipse(11, -7, 10, 3.5, "#ffe0ad", -.3);
  ellipse(0, 0, 9, 13, v.color);
  ellipse(3, 0, 7.5, 7.5, "#f1d7a9");
  ellipse(0, -1, 6.5, 7.5, "#5c4c3c");
  ctx.restore();
}

function drawFish(f) {
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate(f.a);
  const wiggle = Math.sin(f.tail) * 5;
  const [base, patch] = f.palette;
  if (f.dash > 0 || f.windup > 0) {
    ctx.strokeStyle = f.dash > 0 ? "#d5fff0b0" : "#fff1adbb";
    ctx.lineWidth = f.dash > 0 ? 3 : 2;
    ctx.beginPath();
    if (f.dash > 0) {
      ctx.moveTo(-22, -8); ctx.lineTo(-52, -8);
      ctx.moveTo(-26, 7); ctx.lineTo(-44, 7);
    } else {
      ctx.arc(2, 0, 20, -.7, .7);
    }
    ctx.stroke();
  }
  ellipse(1, 3, 18, 9, "#0c2e2c55");
  ellipse(0, -8, 9, 3, base, .5);
  ellipse(0, 8, 9, 3, base, -.5);
  ctx.beginPath();
  ctx.moveTo(-10, -3);
  ctx.quadraticCurveTo(-19, -4, -27, -8 + wiggle);
  ctx.lineTo(-24, wiggle);
  ctx.lineTo(-27, 8 + wiggle);
  ctx.quadraticCurveTo(-19, 4, -10, 3);
  ctx.fillStyle = base;
  ctx.fill();
  ellipse(0, 0, 17, 9, base);
  ellipse(8, -1, 6, 6, patch, .5);
  ellipse(-7, 2, 5, 5, patch, -.5);
  ellipse(12, -4, 1.6, 1.6, "#283632");
  ellipse(12, 4, 1.6, 1.6, "#283632");
  ctx.restore();

  if (f.isPlayer) {
    ring(f.x, f.y, 22, 20, f.flash > 0 ? "#ffc886" : "#fff7d9", 2);
    ctx.beginPath();
    ctx.moveTo(f.x - 5, f.y - 28);
    ctx.lineTo(f.x + 5, f.y - 28);
    ctx.lineTo(f.x, f.y - 22);
    ctx.fillStyle = "#fff7d9";
    ctx.fill();
  }
}

function draw() {
  ctx.drawImage(background, 0, 0);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, pond.rx - 5, pond.ry - 5, 0, 0, TAU);
  ctx.clip();
  for (let i = 0; i < 32; i++) {
    const x = (46 + i * 137) % 960, y = (86 + i * 71) % 570;
    const sway = Math.sin(elapsed * .8 + i) * 9;
    ctx.beginPath();
    ctx.moveTo(x + sway, y);
    ctx.quadraticCurveTo(x + 14 + sway, y - 4, x + 29 + sway, y);
    ctx.strokeStyle = "#c0e7ce25";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (throwEvent) {
    const { x, y, from, t } = throwEvent;
    ring(x, y, 34 + Math.sin(t * 12) * 5, 19, "#ffec9f", 2);
    if (t > .32) {
      const u = (t - .32) / .73;
      for (let i = 0; i < 6; i++) {
        ellipse(from.x + (x - from.x) * u + (i - 2.5) * 6 * u,
          from.y + (y - from.y) * u - Math.sin(u * Math.PI) * (54 + i * 4), 3.2, 3.2, "#fff0b6");
      }
    }
  }
  if (state === "tutorial" && lessonStep === 1) {
    ring(marker.x, marker.y, 24 + Math.sin(elapsed * 5) * 3, 22, "#ffe7a5", 3);
  }
  for (const pellet of food) {
    ellipse(pellet.x, pellet.y + 1, 5, 3.6, "#203a2b");
    ellipse(pellet.x, pellet.y, 4, 3.3, "#f9c979");
  }
  for (const e of effects) {
    const progress = 1 - e.t / e.max;
    ctx.globalAlpha = 1 - progress;
    ring(e.x, e.y, 5 + progress * 31, 3 + progress * 18, e.color);
  }
  ctx.globalAlpha = 1;
  for (let i = 1; i < fish.length; i++) drawFish(fish[i]);
  drawFish(player);
  ctx.restore();
  for (const visitor of visitors) drawVisitor(visitor);
}

const moveKeys = new Set(["w", "a", "s", "d", "arrowup", "arrowleft", "arrowdown", "arrowright"]);
window.addEventListener("keydown", event => {
  const key = event.key.toLowerCase();
  if (key === "escape" && (isActive() || state === "paused")) {
    if (!event.repeat) setState(isActive() ? "paused" : pausedFrom);
    return;
  }
  if (!isActive() || (!moveKeys.has(key) && key !== "shift")) return;
  event.preventDefault();
  if (key === "shift") {
    if (!event.repeat) playerBurst();
  } else keys.add(key);
});
window.addEventListener("keyup", event => keys.delete(event.key.toLowerCase()));
window.addEventListener("blur", () => { if (isActive()) setState("paused"); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden && isActive()) setState("paused");
});

function moveStick(event) {
  const bounds = ui.stick.getBoundingClientRect();
  const x = event.clientX - bounds.left - bounds.width / 2;
  const y = event.clientY - bounds.top - bounds.height / 2;
  const distance = Math.hypot(x, y);
  const travel = bounds.width * .26;
  const limit = Math.max(travel, distance);
  touch = { id: event.pointerId, x: distance > 5 ? x / limit : 0, y: distance > 5 ? y / limit : 0 };
  ui.stick.firstElementChild.style.transform = `translate(${touch.x * travel}px, ${touch.y * travel}px)`;
}

ui.stick.addEventListener("pointerdown", event => {
  if (event.button !== 0 || touch || !isActive()) return;
  event.preventDefault();
  ui.stick.setPointerCapture(event.pointerId);
  moveStick(event);
});
ui.stick.addEventListener("pointermove", event => { if (touch?.id === event.pointerId) moveStick(event); });
for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
  ui.stick.addEventListener(name, event => {
    if (touch?.id !== event.pointerId) return;
    touch = null;
    ui.stick.firstElementChild.style.transform = "";
  });
}

ui.dash.addEventListener("pointerdown", event => {
  // A second finger is a non-primary touch pointer, so only check its button.
  if (event.button !== 0) return;
  event.preventDefault();
  playerBurst();
});
ui.dash.addEventListener("click", event => {
  if (event.detail === 0) playerBurst();
});
ui.pause.addEventListener("click", () => setState("paused"));
ui.resume.addEventListener("click", () => setState(pausedFrom));
for (const button of [ui.start, ui.retry, ui.lessonStart, ui.skipLesson]) {
  button.addEventListener("click", startSurvival);
}
for (const button of [ui.pauseHome, ui.resultHome, ui.lessonHome]) {
  button.addEventListener("click", () => { reset(); setState("home"); });
}
ui.learn.addEventListener("click", () => startLesson(1));
ui.lessonReset.addEventListener("click", () => startLesson(lessonStep));

let previous = performance.now();
let accumulator = 0;
const step = 1 / 120;
function frame(now) {
  if (isActive()) {
    accumulator += clamp((now - previous) / 1000, 0, .1);
    while (accumulator >= step && isActive()) {
      update(step);
      accumulator -= step;
    }
    updateHud();
  } else accumulator = 0;
  previous = now;
  if (state !== "home") draw();
  requestAnimationFrame(frame);
}
reset();
setState("home");
requestAnimationFrame(frame);
