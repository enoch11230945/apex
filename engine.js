/**
 * Linus Torvalds' Mobile Engine - 2026 MEME ARBITRAGE UPDATE
 * Pure Data-Oriented Design (DOD). Flattened Arrays. Zero-GC. Super-Additive Synergy.
 */
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d', { alpha: false });

// --- UI Handles ---
const uiMenu = document.getElementById('ui-menu'), uiUpgrade = document.getElementById('ui-upgrade'),
    uiShop = document.getElementById('ui-shop'), uiGameOver = document.getElementById('ui-gameover'),
    uiFailOffer = document.getElementById('ui-fail-offer'), uiFailOfferIap = document.getElementById('ui-fail-offer-iap');
const hud = document.getElementById('hud'), hudHp = document.getElementById('hud-hp'),
    hudLevel = document.getElementById('hud-level'), hudStats = document.getElementById('hud-stats'),
    hudBytes = document.getElementById('hud-bytes');
const cardsContainer = document.getElementById('upgrade-cards'), shopCardsContainer = document.getElementById('shop-cards');

// --- System Constants ---
const GAME_WIDTH = 450, GAME_HEIGHT = 800;
const MAX_BRICKS = 600, MAX_BALLS = 350, MAX_GATES = 30, PHYSICS_STEPS = 2;

// --- Bitmask Flags ---
const FLAG_ACTIVE = 1 << 0;
const FLAG_ICE = 1 << 1;
const FLAG_EXPLOSIVE = 1 << 2;
const FLAG_POISON = 1 << 3;
const FLAG_FIRE = 1 << 4;
const FLAG_PIERCE = 1 << 5;
const FLAG_NEARMISS = 1 << 6;
const FLAG_HARDENED = 1 << 7;
const FLAG_BOSS = 1 << 8;
const FLAG_BRITTLE = 1 << 9;
const FLAG_LEAKING = 1 << 10;

const PALETTE = ['#f8fafc', '#ef4444', '#38bdf8', '#10b981', '#fbbf24', '#a855f7'];

// --- DOD: 1D Flattened Arrays (SoA) for ZERO GC ---
const ballX = new Float32Array(MAX_BALLS);
const ballY = new Float32Array(MAX_BALLS);
const ballDX = new Float32Array(MAX_BALLS);
const ballDY = new Float32Array(MAX_BALLS);
const ballRadius = new Float32Array(MAX_BALLS);
const ballDmgM = new Float32Array(MAX_BALLS);
const ballSpdM = new Float32Array(MAX_BALLS);
const ballState = new Uint32Array(MAX_BALLS);
const ballCd = new Uint8Array(MAX_BALLS);
const ballParry = new Uint8Array(MAX_BALLS);
const ballTrail = new Float32Array(MAX_BALLS * 10);
const ballColorIdx = new Uint8Array(MAX_BALLS);

const brickX = new Float32Array(MAX_BRICKS);
const brickY = new Float32Array(MAX_BRICKS);
const brickW = new Float32Array(MAX_BRICKS);
const brickH = new Float32Array(MAX_BRICKS);
const brickHp = new Float32Array(MAX_BRICKS);
const brickMaxHp = new Float32Array(MAX_BRICKS);
const brickState = new Uint32Array(MAX_BRICKS);
const brickBurn = new Uint8Array(MAX_BRICKS);
const brickColor = new Array(MAX_BRICKS);

// --- Spatial Hash Grid (O(1) Memory, O(N) Compute) ---
const CELL_SIZE = 32;
const COLS = Math.ceil(GAME_WIDTH / CELL_SIZE), ROWS = Math.ceil(GAME_HEIGHT / CELL_SIZE);
const MAX_CELL_CAP = 8;
const grid = new Uint16Array(COLS * ROWS * MAX_CELL_CAP);
const gridCounts = new Uint8Array(COLS * ROWS);

// Other Entities (Pre-allocated Object Pools)
const gates = new Array(MAX_GATES); for (let i = 0; i < MAX_GATES; i++) gates[i] = { x: 0, y: 0, w: 0, h: 0, type: '', value: 0, active: false, color: '' };
const MAX_PARTICLES = 150; const particles = new Array(MAX_PARTICLES); for (let i = 0; i < MAX_PARTICLES; i++) particles[i] = { x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 0, color: '', active: false };
const MAX_ARCS = 30; const arcs = new Array(MAX_ARCS); for (let i = 0; i < MAX_ARCS; i++) arcs[i] = { x1: 0, y1: 0, x2: 0, y2: 0, life: 0, active: false };
const MAX_DROPS = 150; const drops = new Array(MAX_DROPS); for (let i = 0; i < MAX_DROPS; i++) drops[i] = { x: 0, y: 0, size: 18, active: false, type: '', color: '', text: '' };
const MAX_TEXTS = 20; const floatingTexts = new Array(MAX_TEXTS); for (let i = 0; i < MAX_TEXTS; i++) floatingTexts[i] = { x: 0, y: 0, text: '', color: '', life: 0, active: false, dy: 0 };

let animationId = null, gameState = 'MENU', globalClock = 0;
let runBytes = 0, isFastForward = false, isAutoPick = false, distanceMoved = 0;
let hitStopFrames = 0, screenShake = 0, globalCombo = 0, comboTimer = 0;
const COMBO_DECAY_FRAMES = 150;
let timeScale = 1.0, timeDilationFrames = 0;

// --- Dopamine & RPE Engine ---
let dropCravingAccumulator = 0.0, framesSinceLastReward = 0;
let runHasUsedRevive = false, isMonetizationPending = false;

const TIER_VAL = { 'COMMON': 1, 'UNCOMMON': 2, 'RARE': 3, 'EPIC': 4 };
const SAVE_KEY = '2026_meme_arbitrage_save_v2';
const defaultData = {
    bytes: 0, baseDmg: 1, maxHp: 3, paddleWidth: 75, startBalls: 1, maxDepthReached: 1, hiddenPityCounter: 0,
    chanceFire: 0, chanceIce: 0, chancePoison: 0, chancePierce: 0, chanceExplosive: 0, chanceSmall: 0, chanceBig: 0,
    costs: { dmg: 50, hp: 40, width: 30, balls: 150, fire: 100, ice: 100, poison: 100, pierce: 150, explosive: 120, small: 120, big: 120 }
};
let persistentData = { ...defaultData };

function loadData() {
    try {
        const saved = localStorage.getItem(SAVE_KEY);
        if (saved) {
            const parsed = JSON.parse(saved);
            persistentData = { ...defaultData, ...parsed, costs: { ...defaultData.costs, ...(parsed.costs || {}) } };
        }
    } catch (e) { console.warn("Failed to load local storage."); }
}
function saveData() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(persistentData)); } catch (e) { } }

const playerStats = { maxHp: 3, hp: 3, level: 0, damage: 1, baseSpeedMult: 1.0, ballsPerLaunch: 1 };
const keys = { ArrowLeft: false, ArrowRight: false, a: false, d: false };
const paddle = { x: GAME_WIDTH / 2 - 37.5, y: GAME_HEIGHT - 65, width: 75, height: 12, speed: 12, color: '#10b981' };
let activeBrickCount = 0, activeBallCount = 0, pendingLaunch = true;

// --- Input Handling ---
function getPointerX(e) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = GAME_WIDTH / rect.width;
    let clientX = e.clientX; if (e.touches && e.touches.length > 0) clientX = e.touches[0].clientX;
    return (clientX - rect.left) * scaleX;
}
window.addEventListener('keydown', (e) => { if (keys.hasOwnProperty(e.key)) keys[e.key] = true; if (e.code === 'Space' && gameState === 'PLAYING' && pendingLaunch) launchBalls(); });
window.addEventListener('keyup', (e) => { if (keys.hasOwnProperty(e.key)) keys[e.key] = false; });
canvas.addEventListener('touchmove', (e) => { if (gameState === 'PLAYING') { paddle.x = getPointerX(e) - paddle.width / 2; clampPaddle(); e.preventDefault(); } }, { passive: false });
canvas.addEventListener('mousemove', (e) => { if (gameState === 'PLAYING') { paddle.x = getPointerX(e) - paddle.width / 2; clampPaddle(); } });
canvas.addEventListener('touchstart', (e) => { if (gameState === 'PLAYING' && pendingLaunch) { launchBalls(); e.preventDefault(); } }, { passive: false });
canvas.addEventListener('mousedown', (e) => { if (gameState === 'PLAYING' && pendingLaunch) launchBalls(); });

document.getElementById('btn-speed').onclick = (e) => { isFastForward = !isFastForward; e.target.innerText = isFastForward ? 'x2' : 'x1'; };
document.getElementById('btn-auto').onclick = (e) => { isAutoPick = !isAutoPick; e.target.style.color = isAutoPick ? 'var(--accent)' : 'var(--text-color)'; };

// --- Core DOD Methods ---
function buildSpatialGrid() {
    gridCounts.fill(0); // Zero-GC reset
    for (let i = 0; i < MAX_BRICKS; i++) {
        if ((brickState[i] & FLAG_ACTIVE) === 0) continue;
        const sc = Math.max(0, Math.min(COLS - 1, Math.floor(brickX[i] / CELL_SIZE)));
        const ec = Math.max(0, Math.min(COLS - 1, Math.floor((brickX[i] + brickW[i]) / CELL_SIZE)));
        const sr = Math.max(0, Math.min(ROWS - 1, Math.floor(brickY[i] / CELL_SIZE)));
        const er = Math.max(0, Math.min(ROWS - 1, Math.floor((brickY[i] + brickH[i]) / CELL_SIZE)));
        for (let r = sr; r <= er; r++) {
            for (let c = sc; c <= ec; c++) {
                const cellIdx = r * COLS + c;
                if (gridCounts[cellIdx] < MAX_CELL_CAP) {
                    grid[cellIdx * MAX_CELL_CAP + gridCounts[cellIdx]] = i;
                    gridCounts[cellIdx]++;
                }
            }
        }
    }
}

function triggerScreenShake(intensity) { screenShake = Math.min(25, screenShake + intensity); }
function triggerHitStop(frames) { hitStopFrames = Math.max(hitStopFrames, frames); }
function triggerTimeDilation(scale, frames) { timeScale = scale; timeDilationFrames = Math.max(timeDilationFrames, frames); }

function spawnText(x, y, text, color) {
    for (let i = 0; i < MAX_TEXTS; i++) {
        if (!floatingTexts[i].active) {
            floatingTexts[i].active = true; floatingTexts[i].x = x; floatingTexts[i].y = y;
            floatingTexts[i].text = text; floatingTexts[i].color = color; floatingTexts[i].life = 1.0; floatingTexts[i].dy = -1.2; return;
        }
    }
}

function registerCombo() {
    globalCombo++; comboTimer = COMBO_DECAY_FRAMES;
    if (globalCombo % 25 === 0) spawnText(GAME_WIDTH / 2, 220, `BURST x${globalCombo}!`, '#fef08a');
}

function spawnExplosion(x, y, color, count) {
    let spawned = 0;
    for (let i = 0; i < MAX_PARTICLES && spawned < count; i++) {
        if (!particles[i].active) {
            const a = Math.random() * Math.PI * 2; const s = Math.random() * 4 + 1;
            particles[i].active = true; particles[i].x = x; particles[i].y = y;
            particles[i].vx = Math.cos(a) * s; particles[i].vy = Math.sin(a) * s;
            particles[i].life = 1.0; particles[i].maxLife = Math.random() * 0.4 + 0.3;
            particles[i].color = color; spawned++;
        }
    }
}

// --- Dopamine / RPE Scheduler ---
function evaluateDopamineDrop(bx, by, isElite) {
    framesSinceLastReward++;
    const healthPressure = Math.max(1.0, (playerStats.maxHp - playerStats.hp) * 2.5);
    const starvation = Math.max(1.0, framesSinceLastReward / 600.0);
    dropCravingAccumulator += (isElite ? 45.0 : 1.5) * healthPressure * starvation + (persistentData.hiddenPityCounter || 0) * 0.1;

    if (dropCravingAccumulator > Math.random() * 100) {
        spawnDrop(bx, by, isElite, false);
        dropCravingAccumulator = 0; framesSinceLastReward = 0; persistentData.hiddenPityCounter = 0;
        triggerHitStop(3);
    }
}

function triggerBossDeath(bx, by, bw, bh) {
    triggerHitStop(6); triggerScreenShake(18);
    spawnDrop(bx + bw / 2, by + bh / 2, true, false);
    const lootAmount = Math.min(25, 10 + Math.floor(playerStats.level / 5));
    for (let i = 0; i < lootAmount; i++) spawnDrop(bx + bw * Math.random(), by + bh * Math.random(), false, true);
    spawnText(bx + bw / 2, by - 20, "CORE DESTROYED", "#fbbf24");
}

function rollBallTraits() {
    let radius = 4.5, dmgMult = 1.0, spdMult = 1.0;
    const wSmall = persistentData.chanceSmall * 100, wBig = persistentData.chanceBig * 100;
    let sRoll = Math.random() * (100 + wSmall + wBig);
    if (sRoll < wSmall) { radius = 1.4; dmgMult = 0.5; spdMult = 1.45; }
    else if (sRoll < wSmall + wBig) { radius = 9.5; dmgMult = 4.0; spdMult = 0.75; }

    let stateMask = FLAG_ACTIVE;
    let cIdx = 0;
    if (Math.random() < persistentData.chanceFire) { stateMask |= FLAG_FIRE; cIdx = 1; }
    if (Math.random() < persistentData.chanceIce) { stateMask |= FLAG_ICE; cIdx = 2; }
    if (Math.random() < persistentData.chancePoison) { stateMask |= FLAG_POISON; cIdx = 3; }
    if (Math.random() < persistentData.chancePierce) { stateMask |= FLAG_PIERCE; cIdx = 4; }
    if (Math.random() < persistentData.chanceExplosive) { stateMask |= FLAG_EXPLOSIVE; cIdx = 5; }

    return { mask: stateMask, radius, dmgMult, spdMult, cIdx };
}

function spawnBall(x, y, dx, dy) {
    for (let i = 0; i < MAX_BALLS; i++) {
        if ((ballState[i] & FLAG_ACTIVE) === 0) {
            const t = rollBallTraits();
            ballState[i] = t.mask; ballX[i] = x; ballY[i] = y;
            ballRadius[i] = t.radius; ballDmgM[i] = t.dmgMult; ballSpdM[i] = t.spdMult;
            ballDX[i] = dx * t.spdMult; ballDY[i] = dy * t.spdMult;
            ballColorIdx[i] = t.cIdx; ballCd[i] = 15; ballParry[i] = 0;
            for (let j = 0; j < 10; j += 2) { ballTrail[i * 10 + j] = x; ballTrail[i * 10 + j + 1] = y; }
            activeBallCount++; updateHUD(); return true;
        }
    }
    return false;
}

function spawnGate(x, y, w, h, currentLevel) {
    for (let i = 0; i < MAX_GATES; i++) {
        if (!gates[i].active) {
            gates[i].active = true; gates[i].x = x; gates[i].y = y; gates[i].w = w; gates[i].h = h;
            const scaledLevel = currentLevel / 15;
            if (Math.random() < Math.min(0.95, scaledLevel / 8)) {
                if (Math.random() < 0.6) { gates[i].type = 'DIV'; gates[i].value = Math.min(4, 2 + Math.floor(scaledLevel / 5)); gates[i].color = 'rgba(245, 158, 11, 0.4)'; }
                else { gates[i].type = 'SUB'; gates[i].value = Math.floor(Math.random() * 5) + 3 + Math.floor(scaledLevel); gates[i].color = 'rgba(239, 68, 68, 0.4)'; }
            } else {
                if (Math.random() < 0.6) { gates[i].type = 'ADD'; gates[i].value = 2; gates[i].color = 'rgba(16, 185, 129, 0.25)'; }
                else { gates[i].type = 'MUL'; gates[i].value = 2; gates[i].color = 'rgba(59, 130, 246, 0.25)'; }
            }
            return;
        }
    }
}

function applyGateEffect(gate, bIdx) {
    let toSpawn = 0, toKill = false;
    switch (gate.type) { case 'ADD': toSpawn = gate.value; break; case 'MUL': toSpawn = gate.value - 1; break; case 'SUB': toKill = true; break; case 'DIV': if (Math.random() < 0.5) toKill = true; break; }
    if (toKill) { if (activeBallCount > 1) { ballState[bIdx] &= ~FLAG_ACTIVE; activeBallCount--; updateHUD(); spawnExplosion(ballX[bIdx], ballY[bIdx], '#ef4444', 4); } }
    else { for (let i = 0; i < toSpawn; i++) spawnBall(ballX[bIdx], ballY[bIdx], ballDX[bIdx] / (ballSpdM[bIdx]) + (Math.random() * 1.8 - 0.9), ballDY[bIdx] / (ballSpdM[bIdx]) + (Math.random() * 1.8 - 0.9)); }
}

function spawnDrop(x, y, isElite = false, forceByte = false) {
    for (let i = 0; i < MAX_DROPS; i++) {
        if (!drops[i].active) {
            drops[i].active = true; drops[i].x = x; drops[i].y = y;
            if (forceByte) { drops[i].type = 'BYTE'; drops[i].color = '#a855f7'; drops[i].text = '$'; }
            else if (isElite) { drops[i].type = 'CACHE'; drops[i].color = '#f59e0b'; drops[i].text = '?'; }
            else {
                const r = Math.random();
                if (r < 0.05) { drops[i].type = 'CACHE'; drops[i].color = '#f59e0b'; drops[i].text = '?'; }
                else if (r < 0.15) { drops[i].type = 'MULTI'; drops[i].color = '#10b981'; drops[i].text = '+'; }
                else if (r < 0.35) { drops[i].type = 'WIDE'; drops[i].color = '#3b82f6'; drops[i].text = '<>'; }
                else if (r < 0.50) { drops[i].type = 'SHRINK'; drops[i].color = '#ef4444'; drops[i].text = '><'; }
                else { drops[i].type = 'BYTE'; drops[i].color = '#a855f7'; drops[i].text = '$'; }
            }
            return;
        }
    }
}

function launchBalls() {
    pendingLaunch = false;
    const baseSpd = 8.5 * playerStats.baseSpeedMult;
    for (let i = 0; i < playerStats.ballsPerLaunch; i++) {
        const dx = (Math.random() * 2 - 1) * baseSpd * 0.5;
        const dy = -Math.sqrt(baseSpd * baseSpd - dx * dx);
        spawnBall(paddle.x + paddle.width / 2, paddle.y - 10, dx, dy);
    }
}

function resetToPaddle() {
    for (let i = 0; i < MAX_BALLS; i++) ballState[i] &= ~FLAG_ACTIVE;
    activeBallCount = 0; pendingLaunch = true; updateHUD();
}

function spawnSingleRow(yPos, currentLevel) {
    const cols = 7, padding = 3;
    const bW = (GAME_WIDTH - (padding * (cols + 1))) / cols, bH = 16;
    const scaledLevel = currentLevel / 10;
    const baseHp = Math.floor(1 + scaledLevel + Math.pow(scaledLevel, 1.6) * 1.0);

    if (currentLevel > 0 && currentLevel % 10 === 0) {
        let bIdx = -1; for (let i = 0; i < MAX_BRICKS; i++) { if ((brickState[i] & FLAG_ACTIVE) === 0) { bIdx = i; break; } }
        if (bIdx !== -1) {
            brickX[bIdx] = padding; brickY[bIdx] = yPos; brickW[bIdx] = GAME_WIDTH - (padding * 2); brickH[bIdx] = bH;
            const bossMultiplier = 15 + (currentLevel / 10) * 15;
            brickMaxHp[bIdx] = Math.floor(baseHp * bossMultiplier + (Math.max(1, activeBallCount) * playerStats.damage * 4.0));
            brickHp[bIdx] = brickMaxHp[bIdx]; brickColor[bIdx] = '#ef4444'; // Reddish boss
            brickState[bIdx] = FLAG_ACTIVE | FLAG_BOSS; brickBurn[bIdx] = 0;
            activeBrickCount++;
        }
        return;
    }

    for (let c = 0; c < cols; c++) {
        if (Math.random() > 0.90) {
            if (Math.random() < 0.12) spawnGate(padding + c * (bW + padding), yPos, bW, bH, currentLevel);
            continue;
        }
        let bIdx = -1; for (let i = 0; i < MAX_BRICKS; i++) { if ((brickState[i] & FLAG_ACTIVE) === 0) { bIdx = i; break; } }
        if (bIdx === -1) continue;

        brickX[bIdx] = padding + c * (bW + padding); brickY[bIdx] = yPos; brickW[bIdx] = bW; brickH[bIdx] = bH;
        brickState[bIdx] = FLAG_ACTIVE; brickBurn[bIdx] = 0;

        if (Math.random() < Math.min(0.01 + (scaledLevel * 0.04), 0.85)) { brickMaxHp[bIdx] = Math.floor(baseHp * 0.35) + 3; brickState[bIdx] |= FLAG_HARDENED; brickColor[bIdx] = '#475569'; }
        else { 
            brickMaxHp[bIdx] = baseHp; 
            const hue = (currentLevel * 7 + c * 20) % 360;
            brickColor[bIdx] = `hsl(${hue}, 80%, 65%)`;
        }
        brickHp[bIdx] = brickMaxHp[bIdx]; activeBrickCount++;
    }
}

function initRun() {
    resetToPaddle(); paddle.x = GAME_WIDTH / 2 - paddle.width / 2;
    globalClock = 0; runBytes = 0; distanceMoved = 0; activeBrickCount = 0;
    globalCombo = 0; comboTimer = 0; hitStopFrames = 0; screenShake = 0; runHasUsedRevive = false;
    dropCravingAccumulator = 0; framesSinceLastReward = 0; timeScale = 1.0; timeDilationFrames = 0;

    for (let i = 0; i < MAX_BRICKS; i++) brickState[i] &= ~FLAG_ACTIVE;
    for (let i = 0; i < MAX_DROPS; i++) drops[i].active = false;
    for (let i = 0; i < MAX_GATES; i++) gates[i].active = false;
    for (let i = 0; i < MAX_ARCS; i++) arcs[i].active = false;
    for (let i = 0; i < MAX_TEXTS; i++) floatingTexts[i].active = false;
    for (let r = 0; r < 12; r++) { playerStats.level++; spawnSingleRow(70 + r * 19, playerStats.level); }
    updateHUD();
}

function clampPaddle() { if (paddle.x < 0) paddle.x = 0; if (paddle.x + paddle.width > GAME_WIDTH) paddle.x = GAME_WIDTH - paddle.width; }
function updateHUD() {
    hudHp.innerText = `HP:${playerStats.hp}/${playerStats.maxHp}`;
    hudLevel.innerText = `DPTH:${playerStats.level}`; hudStats.innerText = `DMG:${playerStats.damage}`;
    hudBytes.innerText = `BYTES:${runBytes}`;
}

// --- Monetization Circuit Breaker ---
function evaluateDeadlockAndMonetize() {
    persistentData.maxDepthReached = Math.max(persistentData.maxDepthReached || 1, playerStats.level);
    saveData();
    if ((playerStats.level / persistentData.maxDepthReached) > 0.85 && !runHasUsedRevive) { changeState('FAIL_OFFER'); }
    else { changeState('GAMEOVER'); }
}

document.getElementById('btn-watch-ad').onclick = () => {
    document.getElementById('monetize-spinner').style.display = 'block';
    document.getElementById('btn-watch-ad').style.display = 'none'; document.getElementById('btn-decline-ad').style.display = 'none';

    // Input Barrier to prevent race conditions during async Ad call
    const barrier = document.createElement('div'); barrier.id = 'monetization-barrier';
    document.body.appendChild(barrier);

    isMonetizationPending = true;
    const watchdog = setTimeout(() => { if (isMonetizationPending) triggerIAPFallback(); }, 1200);

    // Simulate Ad API
    new Promise((res, rej) => { setTimeout(() => { if (Math.random() > 0.25) res(); else rej(); }, 800); })
        .then(() => {
            clearTimeout(watchdog); if (!isMonetizationPending) return; isMonetizationPending = false;
            removeInputBarrier(); executeResurrectionWithDivineBomb();
        }).catch(() => {
            clearTimeout(watchdog); if (!isMonetizationPending) return;
            triggerIAPFallback();
        });
};
document.getElementById('btn-decline-ad').onclick = () => changeState('GAMEOVER');
document.getElementById('btn-decline-iap').onclick = () => changeState('GAMEOVER');
document.getElementById('btn-buy-iap').onclick = () => { executeResurrectionWithDivineBomb(); };

function triggerIAPFallback() { isMonetizationPending = false; removeInputBarrier(); changeState('FAIL_OFFER_IAP'); }
function removeInputBarrier() {
    const b = document.getElementById('monetization-barrier'); if (b) b.remove();
    lastFrameTime = performance.now(); // Reset Delta Time after waking up
}

function executeResurrectionWithDivineBomb() {
    runHasUsedRevive = true; playerStats.hp = 1;
    for (let i = 0; i < MAX_BRICKS; i++) {
        if ((brickState[i] & FLAG_ACTIVE) && brickY[i] > GAME_HEIGHT * 0.4) {
            brickState[i] &= ~FLAG_ACTIVE; activeBrickCount--; spawnExplosion(brickX[i], brickY[i], '#fef08a', 4);
        }
    }
    triggerScreenShake(30); resetToPaddle(); changeState('PLAYING');
}

// --- Super-Additive Synergy Matrix ---
function resolveSuperAdditiveCollision(bIdx, brIdx) {
    let baseDmg = Math.max(1, Math.floor(playerStats.damage * ballDmgM[bIdx]));
    let isHardened = (brickState[brIdx] & FLAG_HARDENED);
    let curD = isHardened ? 1 : baseDmg;
    let isSuper = false;

    // Ice + Explosive = Cryo-Shatter
    if ((brickState[brIdx] & FLAG_BRITTLE) && (ballState[bIdx] & FLAG_EXPLOSIVE)) {
        isSuper = true; curD = Math.pow(curD, 3); // Exponential damage
        brickState[brIdx] &= ~FLAG_BRITTLE;
        spawnExplosion(brickX[brIdx], brickY[brIdx], '#38bdf8', 6);
    } else if (brickState[brIdx] & FLAG_BRITTLE) {
        curD *= (isHardened ? 1 : 3); brickState[brIdx] &= ~FLAG_BRITTLE; spawnExplosion(brickX[brIdx], brickY[brIdx], '#38bdf8', 6);
    }

    if (ballParry[bIdx] > 0) curD *= 5;
    if (ballState[bIdx] & FLAG_FIRE) brickBurn[brIdx] = isHardened ? 1 : 3;
    if (ballState[bIdx] & FLAG_ICE) brickState[brIdx] |= FLAG_BRITTLE;
    if (ballState[bIdx] & FLAG_POISON) brickState[brIdx] |= FLAG_LEAKING;

    brickHp[brIdx] -= curD;
    if (brickHp[brIdx] <= 0) {
        brickState[brIdx] &= ~FLAG_ACTIVE; activeBrickCount--; registerCombo();
        let isBoss = brickState[brIdx] & FLAG_BOSS;
        if (isBoss) triggerBossDeath(brickX[brIdx], brickY[brIdx], brickW[brIdx], brickH[brIdx]);

        if (isSuper) {
            if (!isBoss) { triggerScreenShake(25); triggerHitStop(12); }
            spawnExplosion(brickX[brIdx], brickY[brIdx], '#38bdf8', 25);
            // Circuit Breaker: Prevent Entity State Explosion OOM
            if (activeBallCount < MAX_BALLS * 0.85) {
                for (let i = 0; i < 8; i++) spawnBall(brickX[brIdx], brickY[brIdx], (Math.random() * 4 - 2), (Math.random() * 4 - 2));
            } else {
                triggerExplosionLogic(brickX[brIdx], brickY[brIdx], 2.5); // Fallback to safe shockwave
            }
        } else if (ballState[bIdx] & FLAG_EXPLOSIVE) {
            triggerExplosionLogic(brickX[brIdx] + brickW[brIdx] / 2, brickY[brIdx] + brickH[brIdx] / 2, ballDmgM[bIdx]);
        } else if (!isBoss) {
            spawnExplosion(brickX[brIdx], brickY[brIdx], brickColor[brIdx], 4);
            evaluateDopamineDrop(brickX[brIdx] + brickW[brIdx] / 2, brickY[brIdx] + brickH[brIdx] / 2, false);
        }
    }
}

function triggerExplosionLogic(cx, cy, radiusScale = 1.0) {
    spawnExplosion(cx, cy, '#ef4444', 15); const rSq = (100 * radiusScale) ** 2;
    for (let i = 0; i < MAX_BRICKS; i++) {
        if ((brickState[i] & FLAG_ACTIVE) === 0) continue;
        const distSq = (cx - (brickX[i] + brickW[i] / 2)) ** 2 + (cy - (brickY[i] + brickH[i] / 2)) ** 2;
        if (distSq <= rSq) {
            brickHp[i] -= ((brickState[i] & FLAG_HARDENED) ? 1 : playerStats.damage);
            if (brickHp[i] <= 0) {
                brickState[i] &= ~FLAG_ACTIVE; activeBrickCount--; registerCombo();
                if (brickState[i] & FLAG_BOSS) triggerBossDeath(brickX[i], brickY[i], brickW[i], brickH[i]);
                else { spawnExplosion(brickX[i], brickY[i], brickColor[i], 4); evaluateDopamineDrop(brickX[i], brickY[i], false); }
            }
        }
    }
}

// --- Main Update Loop ---
function update() {
    if (gameState !== 'PLAYING') return;
    if (keys.ArrowLeft || keys.a) paddle.x -= paddle.speed;
    if (keys.ArrowRight || keys.d) paddle.x += paddle.speed;
    clampPaddle();
    if (screenShake > 0) screenShake *= 0.88; if (screenShake < 0.5) screenShake = 0;
    for (let i = 0; i < MAX_TEXTS; i++) { let t = floatingTexts[i]; if (t.active) { t.y += t.dy; t.life -= 0.025; if (t.life <= 0) t.active = false; } }
    if (hitStopFrames > 0) { hitStopFrames--; return; }

    globalClock++;
    if (comboTimer > 0) { comboTimer--; if (comboTimer === 0) globalCombo = 0; }
    if (timeDilationFrames > 0) { timeScale = 0.25; timeDilationFrames--; } else { timeScale = 1.0; }

    if (globalClock % 60 === 0 && !pendingLaunch) {
        for (let i = 0; i < MAX_BRICKS; i++) {
            if ((brickState[i] & FLAG_ACTIVE) === 0) continue;
            let dmgTaken = 0;
            if (brickBurn[i] > 0) { dmgTaken += ((brickState[i] & FLAG_HARDENED) ? 1 : playerStats.damage); brickBurn[i]--; spawnExplosion(brickX[i] + brickW[i] / 2, brickY[i] + brickH[i] / 2, '#ef4444', 1); }
            if (brickState[i] & FLAG_LEAKING) { dmgTaken += 1; spawnExplosion(brickX[i] + brickW[i] / 2, brickY[i] + brickH[i] / 2, '#10b981', 1); }
            if (dmgTaken > 0) {
                brickHp[i] -= dmgTaken;
                if (brickHp[i] <= 0) {
                    brickState[i] &= ~FLAG_ACTIVE; activeBrickCount--; registerCombo();
                    if (brickState[i] & FLAG_BOSS) triggerBossDeath(brickX[i], brickY[i], brickW[i], brickH[i]);
                    else { spawnExplosion(brickX[i], brickY[i], PALETTE[brickColorIdx[i]], 4); evaluateDopamineDrop(brickX[i], brickY[i], false); }
                }
            }
        }
    }

    for (let i = 0; i < MAX_PARTICLES; i++) { let p = particles[i]; if (p.active) { p.x += p.vx; p.y += p.vy; p.life -= p.maxLife * 0.05; if (p.life <= 0) p.active = false; } }
    for (let i = 0; i < MAX_ARCS; i++) { if (arcs[i].active) { arcs[i].life -= 0.12; if (arcs[i].life <= 0) arcs[i].active = false; } }
    for (let i = 0; i < MAX_DROPS; i++) {
        let d = drops[i];
        if (d.active) {
            d.y += 3.2;
            if (d.y + d.size >= paddle.y && d.y <= paddle.y + paddle.height && d.x + d.size >= paddle.x && d.x <= paddle.x + paddle.width) {
                d.active = false;
                if (d.type === 'BYTE') { runBytes += 5 + Math.floor(playerStats.level / 2); updateHUD(); spawnText(d.x, d.y, '+$', '#d8b4fe'); }
                else if (d.type === 'CACHE') { changeState('UPGRADE'); return; }
                else if (d.type === 'MULTI') { const bSpd = 8.5 * playerStats.baseSpeedMult; spawnBall(paddle.x + paddle.width / 2, paddle.y - 10, -bSpd * 0.5, -bSpd * 0.8); spawnBall(paddle.x + paddle.width / 2, paddle.y - 10, bSpd * 0.5, -bSpd * 0.8); spawnText(d.x, d.y, 'DUAL', '#10b981'); }
                else if (d.type === 'WIDE') { paddle.width = Math.min(220, paddle.width + 25); spawnText(d.x, d.y, 'EXT', '#3b82f6'); }
                else if (d.type === 'SHRINK') { paddle.width = Math.max(35, paddle.width - 20); spawnText(d.x, d.y, 'ERR', '#ef4444'); }
            } else if (d.y > GAME_HEIGHT) { d.active = false; }
        }
    }
    if (pendingLaunch) return;

    buildSpatialGrid();

    const descentSpeed = (0.08 + (playerStats.level / 10 * 0.015)) * timeScale;
    for (let i = 0; i < MAX_GATES; i++) if (gates[i].active) { gates[i].y += descentSpeed; if (gates[i].y > GAME_HEIGHT) gates[i].active = false; }

    let memoryOverflow = false;
    for (let i = 0; i < MAX_BRICKS; i++) {
        if (brickState[i] & FLAG_ACTIVE) {
            brickY[i] += descentSpeed;
            if (brickY[i] + brickH[i] >= paddle.y - 12) memoryOverflow = true;
        }
    }

    if (memoryOverflow) { evaluateDeadlockAndMonetize(); return; }

    distanceMoved += descentSpeed;
    if (distanceMoved >= 19) { distanceMoved -= 19; playerStats.level++; spawnSingleRow(70 - 19 + distanceMoved, playerStats.level); updateHUD(); }

    const dt = (1.0 / PHYSICS_STEPS) * timeScale;
    for (let step = 0; step < PHYSICS_STEPS; step++) {
        for (let i = 0; i < MAX_BALLS; i++) {
            if ((ballState[i] & FLAG_ACTIVE) === 0) continue;
            if (step === 0) {
                for (let j = 8; j >= 2; j -= 2) { ballTrail[i * 10 + j] = ballTrail[i * 10 + j - 2]; ballTrail[i * 10 + j + 1] = ballTrail[i * 10 + j - 1]; }
                ballTrail[i * 10] = ballX[i]; ballTrail[i * 10 + 1] = ballY[i];
            }

            if (ballCd[i] > 0) ballCd[i]--;
            if (ballParry[i] > 0) ballParry[i]--;

            const minVy = 1.6 * ballSpdM[i];
            if (Math.abs(ballDY[i]) < minVy) ballDY[i] = (ballDY[i] >= 0) ? minVy : -minVy;

            ballX[i] += ballDX[i] * dt;
            if (ballX[i] - ballRadius[i] < 0) { ballX[i] = ballRadius[i]; ballDX[i] = Math.abs(ballDX[i]); }
            else if (ballX[i] + ballRadius[i] > GAME_WIDTH) { ballX[i] = GAME_WIDTH - ballRadius[i]; ballDX[i] = -Math.abs(ballDX[i]); }
            handleGridCollisions(i, 'x');

            ballY[i] += ballDY[i] * dt;
            if (ballY[i] - ballRadius[i] < 0) { ballY[i] = ballRadius[i]; ballDY[i] = Math.abs(ballDY[i]); }
            if (ballY[i] + ballRadius[i] > GAME_HEIGHT) { ballState[i] &= ~FLAG_ACTIVE; activeBallCount--; updateHUD(); continue; }
            handleGridCollisions(i, 'y');

            // Near-Miss Engine
            if (ballDY[i] > 0 && ballY[i] + ballRadius[i] >= paddle.y && ballY[i] - ballRadius[i] <= paddle.y + paddle.height &&
                ballX[i] + ballRadius[i] >= paddle.x && ballX[i] - ballRadius[i] <= paddle.x + paddle.width) {

                const isBelow = ballY[i] - ballRadius[i] > paddle.y;
                const distToEdge = Math.min(Math.abs(ballX[i] - paddle.x), Math.abs(ballX[i] - (paddle.x + paddle.width)));

                if (isBelow && distToEdge < 12 && (ballState[i] & FLAG_NEARMISS) === 0) {
                    ballState[i] |= FLAG_NEARMISS;
                    triggerTimeDilation(0.25, 45); spawnText(ballX[i], ballY[i], "ALMOST!", "#ef4444");
                    persistentData.hiddenPityCounter += 15;
                }

                const hitDepth = (ballY[i] + ballRadius[i]) - paddle.y;
                let speed = Math.max(8.5 * playerStats.baseSpeedMult * ballSpdM[i], Math.sqrt(ballDX[i] ** 2 + ballDY[i] ** 2));
                if (hitDepth > paddle.height - 3) { triggerScreenShake(4); spawnText(ballX[i], ballY[i] - 12, 'PARRY!', '#fef08a'); ballParry[i] = 120; spawnExplosion(ballX[i], ballY[i], '#fef08a', 12); speed *= 1.4; }

                const hitPoint = (ballX[i] - (paddle.x + paddle.width / 2)) / (paddle.width / 2);
                ballDX[i] = hitPoint * speed * 0.85;
                ballDY[i] = -Math.sqrt(Math.max(1, speed * speed - ballDX[i] * ballDX[i]));
            } else {
                ballState[i] &= ~FLAG_NEARMISS;
            }

            if (ballCd[i] <= 0) {
                for (let g = 0; g < MAX_GATES; g++) {
                    if (gates[g].active && ballX[i] + ballRadius[i] > gates[g].x && ballX[i] - ballRadius[i] < gates[g].x + gates[g].w &&
                        ballY[i] + ballRadius[i] > gates[g].y && ballY[i] - ballRadius[i] < gates[g].y + gates[g].h) {
                        ballCd[i] = 30; applyGateEffect(gates[g], i); break;
                    }
                }
            }
        }
    }
    if (activeBrickCount <= 0 && !pendingLaunch) { for (let r = 0; r < 8; r++) { playerStats.level++; spawnSingleRow(70 + r * 19, playerStats.level); } updateHUD(); }
    if (activeBallCount <= 0 && !pendingLaunch) { playerStats.hp--; updateHUD(); if (playerStats.hp <= 0) evaluateDeadlockAndMonetize(); else resetToPaddle(); }
}

function handleGridCollisions(bIdx, axis) {
    const bx = ballX[bIdx], by = ballY[bIdx], brad = ballRadius[bIdx];
    const sc = Math.max(0, Math.min(COLS - 1, Math.floor((bx - brad) / CELL_SIZE)));
    const ec = Math.max(0, Math.min(COLS - 1, Math.floor((bx + brad) / CELL_SIZE)));
    const sr = Math.max(0, Math.min(ROWS - 1, Math.floor((by - brad) / CELL_SIZE)));
    const er = Math.max(0, Math.min(ROWS - 1, Math.floor((by + brad) / CELL_SIZE)));
    let hit = false;
    for (let r = sr; r <= er && !hit; r++) {
        for (let c = sc; c <= ec && !hit; c++) {
            const cellIdx = r * COLS + c;
            const count = gridCounts[cellIdx];
            for (let k = 0; k < count; k++) {
                const brIdx = grid[cellIdx * MAX_CELL_CAP + k];
                if ((brickState[brIdx] & FLAG_ACTIVE) === 0) continue;
                const cX = Math.max(brickX[brIdx], Math.min(bx, brickX[brIdx] + brickW[brIdx]));
                const cY = Math.max(brickY[brIdx], Math.min(by, brickY[brIdx] + brickH[brIdx]));
                if ((bx - cX) ** 2 + (by - cY) ** 2 < brad ** 2) {
                    resolveSuperAdditiveCollision(bIdx, brIdx);
                    const p = (ballParry[bIdx] > 0 || (ballState[bIdx] & FLAG_PIERCE) || Math.random() < persistentData.chancePierce);
                    if (!p) { if (axis === 'x') ballDX[bIdx] *= -1; else ballDY[bIdx] *= -1; }
                    hit = true; break;
                }
            }
        }
    }
}

function draw() {
    ctx.save();
    if (screenShake > 0) { ctx.translate((Math.random() - 0.5) * screenShake, (Math.random() - 0.5) * screenShake); }
    ctx.fillStyle = '#020617'; ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    if (gameState === 'MENU' || gameState === 'GAMEOVER' || gameState === 'SHOP' || gameState === 'BOOTLOADER' || gameState.startsWith('FAIL_OFFER')) { ctx.restore(); return; }

    if (globalCombo > 5) {
        ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.12, globalCombo * 0.003)})`;
        ctx.font = 'bold 90px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(globalCombo, GAME_WIDTH / 2, GAME_HEIGHT / 2);
    }
    for (let i = 0; i < MAX_BRICKS; i++) {
        if ((brickState[i] & FLAG_ACTIVE) === 0) continue;
        ctx.fillStyle = brickColor[i] || '#94a3b8';
        ctx.fillRect(brickX[i], brickY[i], brickW[i], brickH[i]);
        if (brickState[i] & FLAG_BOSS) { ctx.strokeStyle = '#f43f5e'; ctx.lineWidth = 3; ctx.strokeRect(brickX[i] + 1, brickY[i] + 1, brickW[i] - 2, brickH[i] - 2); }
        else if (brickState[i] & FLAG_HARDENED) { ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2; ctx.strokeRect(brickX[i] + 1, brickY[i] + 1, brickW[i] - 2, brickH[i] - 2); }
        if (brickState[i] & FLAG_BRITTLE) { ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(brickX[i] + 1, brickY[i] + 1, brickW[i] - 2, brickH[i] - 2); }
        if (brickBurn[i] > 0) { ctx.fillStyle = 'rgba(239,68,68,0.4)'; ctx.fillRect(brickX[i], brickY[i], brickW[i], brickH[i]); }
        if (brickHp[i] >= 1) {
            ctx.fillStyle = (brickState[i] & FLAG_HARDENED) ? '#f8fafc' : 'rgba(255, 255, 255, 0.8)';
            ctx.font = 'bold 11px Consolas'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(brickHp[i] > 9999 ? '9k+' : Math.ceil(brickHp[i]), brickX[i] + brickW[i] / 2, brickY[i] + brickH[i] / 2);
        }
    }
    ctx.lineWidth = 2;
    for (let i = 0; i < MAX_ARCS; i++) { let arc = arcs[i]; if (arc.active) { ctx.globalAlpha = arc.life; ctx.strokeStyle = arc.colorOverride || '#fef08a'; ctx.beginPath(); ctx.moveTo(arc.x1, arc.y1); ctx.lineTo(arc.x2, arc.y2); ctx.stroke(); } }
    ctx.globalAlpha = 1.0;
    for (let i = 0; i < MAX_PARTICLES; i++) { let p = particles[i]; if (p.active) { ctx.globalAlpha = p.life; ctx.fillStyle = p.color; ctx.fillRect(p.x, p.y, 2.5, 2.5); } }
    ctx.globalAlpha = 1.0;
    for (let i = 0; i < MAX_GATES; i++) {
        const g = gates[i];
        if (g.active) {
            ctx.fillStyle = g.color; ctx.fillRect(g.x, g.y, g.w, g.h);
            ctx.strokeStyle = g.color.replace('0.4)', '0.8)'); ctx.lineWidth = 1; ctx.strokeRect(g.x, g.y, g.w, g.h);
            ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 13px Consolas'; ctx.textAlign = 'center';
            ctx.fillText((g.type === 'ADD' ? '+' : g.type === 'MUL' ? 'x' : g.type === 'SUB' ? '-' : '/') + g.value, g.x + g.w / 2, g.y + g.h / 2);
        }
    }
    for (let i = 0; i < MAX_DROPS; i++) { let d = drops[i]; if (d.active) { ctx.fillStyle = d.color; ctx.fillRect(d.x, d.y, d.size, d.size); ctx.fillStyle = (d.type === 'BYTE') ? '#fff' : '#000'; ctx.font = 'bold 14px Consolas'; ctx.fillText(d.text, d.x + d.size / 2, d.y + d.size / 2); } }
    for (let i = 0; i < MAX_TEXTS; i++) { let t = floatingTexts[i]; if (t.active) { ctx.globalAlpha = t.life; ctx.fillStyle = t.color; ctx.font = 'bold 15px Arial'; ctx.fillText(t.text, t.x, t.y); } }
    ctx.globalAlpha = 1.0;
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.4)'; ctx.setLineDash([8, 12]); ctx.beginPath(); ctx.moveTo(0, paddle.y - 12); ctx.lineTo(GAME_WIDTH, paddle.y - 12); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = paddle.color; ctx.beginPath(); ctx.roundRect(paddle.x, paddle.y, paddle.width, paddle.height, 4); ctx.fill();
    for (let i = 0; i < MAX_BALLS; i++) {
        if ((ballState[i] & FLAG_ACTIVE) === 0) continue;
        ctx.beginPath(); ctx.strokeStyle = PALETTE[ballColorIdx[i]]; ctx.globalAlpha = 0.3; ctx.lineWidth = ballRadius[i] * 2;
        ctx.moveTo(ballTrail[i * 10], ballTrail[i * 10 + 1]);
        for (let j = 2; j < 10; j += 2) ctx.lineTo(ballTrail[i * 10 + j], ballTrail[i * 10 + j + 1]);
        ctx.stroke(); ctx.globalAlpha = 1.0;
        ctx.fillStyle = ballParry[i] > 0 ? '#ffffff' : PALETTE[ballColorIdx[i]]; ctx.beginPath();
        ctx.arc(ballX[i], ballY[i], ballRadius[i], 0, Math.PI * 2); ctx.fill();
    }
    if (pendingLaunch) {
        ctx.fillStyle = 'rgba(251, 191, 36, 0.4)'; ctx.beginPath(); ctx.arc(paddle.x + paddle.width / 2, paddle.y - 12, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.6)'; ctx.font = '14px Consolas'; ctx.fillText("TAP TO BOOT", GAME_WIDTH / 2, paddle.y - 40);
    }
    ctx.restore();
}

let lastFrameTime = performance.now();
function gameLoop(now) {
    let rawDt = now - lastFrameTime; lastFrameTime = now;
    if (rawDt > 100) rawDt = 100; // 防禦休眠喚醒的 Delta Time 暴衝
    update(); if (isFastForward) update(); draw(); animationId = requestAnimationFrame(gameLoop);
}

// Menu and Upgrade flows...
function changeState(newState) {
    if (gameState === newState) return; gameState = newState;
    uiMenu.classList.add('hidden'); uiUpgrade.classList.add('hidden'); uiShop.classList.add('hidden'); uiGameOver.classList.add('hidden'); hud.classList.add('hidden'); uiFailOffer.classList.add('hidden'); uiFailOfferIap.classList.add('hidden');
    if (newState === 'MENU') uiMenu.classList.remove('hidden');
    else if (newState === 'PLAYING') { hud.classList.remove('hidden'); updateHUD(); }
    else if (newState === 'BOOTLOADER') { uiUpgrade.classList.remove('hidden'); }
    else if (newState === 'UPGRADE') { document.querySelector('#upgrade-title').innerText = 'CACHE INTERCEPT'; const autoResolved = generateUpgrades(); if (!autoResolved) uiUpgrade.classList.remove('hidden'); }
    else if (newState === 'SHOP') { renderShop(); uiShop.classList.remove('hidden'); }
    else if (newState === 'FAIL_OFFER') { document.getElementById('monetize-spinner').style.display = 'none'; document.getElementById('btn-watch-ad').style.display = 'block'; document.getElementById('btn-decline-ad').style.display = 'block'; uiFailOffer.classList.remove('hidden'); }
    else if (newState === 'FAIL_OFFER_IAP') { uiFailOfferIap.classList.remove('hidden'); }
    else if (newState === 'GAMEOVER') { persistentData.bytes += runBytes; saveData(); document.getElementById('gameover-stats').innerHTML = `內存毀損。 <br>深度: ${playerStats.level}<br><span style="color: var(--currency-color);">獲得: +${runBytes} BYTES</span>`; uiGameOver.classList.remove('hidden'); }
}

// Shop, Upgrades & Boot
const SHOP_ITEMS = [{ id: 'dmg', title: 'CPU 超頻', desc: '基礎傷害 +1', statKey: 'baseDmg', costKey: 'dmg' }, { id: 'hp', title: '備用電源', desc: '最大 HP +1', statKey: 'maxHp', costKey: 'hp' }, { id: 'width', title: '匯流排擴充', desc: '擋板寬度 +10', statKey: 'paddleWidth', costKey: 'width', increment: 10 }, { id: 'small', title: '奈米封裝 (Small)', desc: '可鑽縫小球機率 +5%', statKey: 'chanceSmall', costKey: 'small', increment: 0.05, isPercent: true }, { id: 'big', title: '攻城重砲 (Big)', desc: '4倍傷巨球機率 +5%', statKey: 'chanceBig', costKey: 'big', increment: 0.05, isPercent: true }, { id: 'fire', title: '附魔: 燃燒', desc: '火焰球機率 +5%', statKey: 'chanceFire', costKey: 'fire', increment: 0.05, isPercent: true }, { id: 'ice', title: '附魔: 絕對零度', desc: '冰凍球機率 +5%', statKey: 'chanceIce', costKey: 'ice', increment: 0.05, isPercent: true }, { id: 'poison', title: '附魔: 記憶體洩漏', desc: '毒球機率 +5%', statKey: 'chancePoison', costKey: 'poison', increment: 0.05, isPercent: true }, { id: 'pierce', title: '附魔: 核心漏洞', desc: '絕對穿透球機率 +5%', statKey: 'chancePierce', costKey: 'pierce', increment: 0.05, isPercent: true }, { id: 'explosive', title: '附魔: 內存溢出', desc: '爆破球機率 +5%', statKey: 'chanceExplosive', costKey: 'explosive', increment: 0.05, isPercent: true }];
function renderShop() { document.getElementById('shop-stats').innerText = `資源: ${persistentData.bytes} BYTES`; shopCardsContainer.innerHTML = ''; SHOP_ITEMS.forEach(item => { const cost = persistentData.costs[item.costKey]; const currentVal = item.isPercent ? (persistentData[item.statKey] * 100).toFixed(0) + '%' : persistentData[item.statKey]; const canAfford = persistentData.bytes >= cost; const card = document.createElement('div'); card.className = `card shop-card ${canAfford ? '' : 'disabled'}`; card.innerHTML = `<div class="cost-tag">$ ${cost}</div><h3>${item.title}</h3><p>${item.desc} (當前: ${currentVal})</p>`; card.onclick = () => { if (persistentData.bytes >= cost) { persistentData.bytes -= cost; if (item.increment) persistentData[item.statKey] += item.increment; else persistentData[item.statKey]++; persistentData.costs[item.costKey] = Math.floor(cost * 1.65); saveData(); renderShop(); } }; shopCardsContainer.appendChild(card); }); }
const UPGRADE_POOL = [{ id: 'dmg', title: '超頻', desc: 'DMG +1', tier: 'COMMON', apply: () => playerStats.damage++ }, { id: 'multiball', title: '執行緒分岔', desc: '每次發射額外產出一顆球', tier: 'RARE', apply: () => playerStats.ballsPerLaunch++ }, { id: 'speed', title: '時脈解鎖', desc: '球速 +20%', tier: 'COMMON', apply: () => playerStats.baseSpeedMult *= 1.2 }, { id: 'heal', title: '系統修復', desc: '回復 2 HP', tier: 'UNCOMMON', apply: () => { playerStats.hp = Math.min(playerStats.maxHp, playerStats.hp + 2); } }];
function generateUpgrades() { cardsContainer.innerHTML = ''; let available = [...UPGRADE_POOL]; available.sort(() => Math.random() - 0.5); const choices = available.slice(0, 3); if (isAutoPick) { let bestChoice = choices.reduce((prev, curr) => (TIER_VAL[prev.tier] > TIER_VAL[curr.tier]) ? prev : curr); bestChoice.apply(); changeState('PLAYING'); return true; } choices.forEach(c => { const card = document.createElement('div'); card.className = 'card'; card.style.borderColor = getTierColor(c.tier); card.innerHTML = `<div class="tier" style="color: ${getTierColor(c.tier)}">${c.tier}</div><h3>${c.title}</h3><p>${c.desc}</p>`; card.onclick = () => { c.apply(); changeState('PLAYING'); }; cardsContainer.appendChild(card); }); return false; }
function bootSequence() { playerStats.hp = persistentData.maxHp; playerStats.maxHp = persistentData.maxHp; playerStats.damage = persistentData.baseDmg; playerStats.ballsPerLaunch = persistentData.startBalls; paddle.width = persistentData.paddleWidth; playerStats.level = 0; playerStats.baseSpeedMult = 1.0; playerStats.chanceSmall = persistentData.chanceSmall; playerStats.chanceBig = persistentData.chanceBig; playerStats.chanceFire = persistentData.chanceFire; playerStats.chanceIce = persistentData.chanceIce; playerStats.chancePoison = persistentData.chancePoison; playerStats.chancePierce = persistentData.chancePierce; playerStats.chanceExplosive = persistentData.chanceExplosive; cardsContainer.innerHTML = ''; if (isAutoPick) { initRun(); changeState('PLAYING'); return; } document.querySelector('#upgrade-title').innerText = 'BOOTLOADER';[{ id: 'std', title: '[Boot: 黃金迷因]', desc: '標準配置。無畏腦殘迷因。', tier: 'COMMON', apply: () => { } }, { id: 'aggro', title: '[Boot: 暴怒 Doge]', desc: 'DMG+1, HP=1', tier: 'UNCOMMON', apply: () => { playerStats.damage++; playerStats.hp = 1; playerStats.maxHp = 1; } }].forEach(choice => { const card = document.createElement('div'); card.className = 'card'; card.style.borderColor = getTierColor(choice.tier); card.innerHTML = `<div class="tier" style="color: ${getTierColor(choice.tier)}">${choice.tier}</div><h3>${choice.title}</h3><p>${choice.desc}</p>`; card.onclick = () => { choice.apply(); initRun(); changeState('PLAYING'); }; cardsContainer.appendChild(card); }); changeState('BOOTLOADER'); }
function getTierColor(tier) { switch (tier) { case 'COMMON': return '#94a3b8'; case 'UNCOMMON': return '#10b981'; case 'RARE': return '#3b82f6'; case 'EPIC': return '#a855f7'; default: return '#fff'; } }

loadData();
document.getElementById('btn-start').onclick = bootSequence; document.getElementById('btn-restart').onclick = bootSequence; document.getElementById('btn-to-shop').onclick = () => changeState('SHOP'); document.getElementById('btn-shop-close').onclick = bootSequence;
changeState('MENU'); requestAnimationFrame(gameLoop);