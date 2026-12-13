// Ember Banner Tactics — game state, canvas rendering, input and enemy AI.
// A complete original turn-based tactics game: five heroes, three maps, terrain,
// movement/range highlights, specials with cooldowns, and a hunting enemy phase.

import { COLS, ROWS, TILE, TERRAIN, HERO_CLASSES, HEROES, FOE_CLASSES, FOE_NAMES, CHAPTERS } from './data.js';
import { key, dist, terrainAt, terrainChar, reachable, pathTo, rangeFrom, inRange, attackTiles, strikeDamage, canCounter } from './engine.js';

const $ = (id) => document.getElementById(id);
const canvas = $('board');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');

const state = {
  chapter: 0, difficulty: 'normal', units: [], round: 1,
  phase: 'title', // title | player | enemy | over
  selected: null, hover: null, cursor: { x: 1, y: 3 },
  reach: new Map(), specialArmed: false, acting: null,
  floaters: [], log: [], sound: false, busy: false,
};
const chapter = () => CHAPTERS[state.chapter];
const alive = (side) => state.units.filter((u) => u.hp > 0 && (!side || u.side === side));
const unitAt = (x, y) => state.units.find((u) => u.hp > 0 && u.x === x && u.y === y) || null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- setup
function makeUnit(side, name, clsKey, x, y) {
  const base = side === 'hero' ? HERO_CLASSES[clsKey] : FOE_CLASSES[clsKey];
  const u = {
    id: side + '-' + name.toLowerCase(), side, name, cls: clsKey,
    label: base.label, glyph: base.glyph, colour: base.colour, accent: base.accent,
    maxHp: base.hp, hp: base.hp, move: base.move, moveLeft: base.move,
    atk: base.atk, def: base.def, spd: base.spd, range: [...base.range],
    ability: base.ability || null, abilityText: base.abilityText || null,
    x, y, hasMoved: false, hasActed: false, cooldown: 0, braced: false, chargeBonus: 0,
  };
  if (side === 'foe') {
    if (state.difficulty === 'story') { u.atk = Math.max(1, u.atk - 2); u.maxHp = u.hp = Math.round(u.hp * 0.85); }
    if (state.difficulty === 'hard') { u.atk += 2; u.maxHp = u.hp = Math.round(u.hp * 1.2); }
  }
  return u;
}

function startChapter(idx, keepDifficulty = true) {
  state.chapter = idx;
  if (!keepDifficulty) state.difficulty = 'normal';
  const ch = chapter();
  state.units = [];
  HEROES.forEach((h, i) => state.units.push(makeUnit('hero', h.name, h.cls, ch.heroes[i][0], ch.heroes[i][1])));
  const nameCount = {};
  for (const [cls, x, y] of ch.foes) {
    const n = nameCount[cls] = (nameCount[cls] || 0) + 1;
    const names = FOE_NAMES[cls];
    state.units.push(makeUnit('foe', names[Math.min(n - 1, names.length - 1)], cls, x, y));
  }
  state.round = 1;
  state.phase = 'player';
  state.selected = null; state.reach = new Map(); state.specialArmed = false;
  state.floaters = []; state.log = []; state.busy = false; state.acting = null;
  state.cursor = { x: ch.heroes[0][0], y: ch.heroes[0][1] };
  $('chapter-line').textContent = `Chapter ${idx + 1} · ${ch.title}`;
  $('objective').textContent = ch.objective;
  addLog(ch.intro, 'sys');
  addLog(`Round 1 — your move. ${alive('foe').length} enemies hold the field.`, 'sys');
  hideOverlay();
  select(state.units[0]);
  refresh();
}

function addLog(html, cls = '') {
  state.log.push({ html, cls });
  if (state.log.length > 60) state.log.shift();
  const el = $('log');
  el.innerHTML = state.log.map((e) => `<p class="${e.cls}">${e.html}</p>`).join('');
  el.scrollTop = el.scrollHeight;
}
const who = (u) => `<b class="${u.side}">${u.name}</b>`;

// ---------------------------------------------------------------- selection & actions
function select(u) {
  state.selected = u;
  state.specialArmed = false;
  state.reach = new Map();
  if (u && u.side === 'hero' && state.phase === 'player' && !u.hasMoved && !u.hasActed) {
    u.moveLeft = u.moveLeft ?? u.move;
    state.reach = reachable(chapter(), state.units, u);
  }
  if (u) state.cursor = { x: u.x, y: u.y };
  refresh();
}

function targetsInRange(u) {
  if (!u || u.hasActed) return [];
  return alive(u.side === 'hero' ? 'foe' : 'hero').filter((t) => inRange(chapter(), u, u.x, u.y, t));
}

// Bram's aura: heroes beside a living knight take 2 less; braced knight takes 4 less.
function auraDef(defender) {
  if (defender.side !== 'hero') return 0;
  let bonus = defender.braced ? 4 : 0;
  const knight = alive('hero').find((u) => u.cls === 'knight');
  if (knight && knight !== defender && dist(knight, defender) === 1) bonus += 2;
  return bonus;
}

function floater(u, text, colour, sticky = false) {
  state.floaters.push({ x: u.x, y: u.y, text, colour, born: performance.now(), sticky });
}

function dealDamage(attacker, defender, amount, verb = 'hits') {
  defender.hp = Math.max(0, defender.hp - amount);
  floater(defender, '-' + amount, defender.side === 'hero' ? '#ff8a70' : '#ffd75e');
  beep(defender.side === 'hero' ? 160 : 320, 0.09);
  addLog(`${who(attacker)} ${verb} ${who(defender)} for <b>${amount}</b>.` +
    (defender.hp === 0 ? ` ${who(defender)} falls!` : ` (${defender.hp}/${defender.maxHp} HP)`));
  if (defender.hp === 0 && state.selected === defender) state.selected = null;
}

function attack(attacker, defender) {
  const dmg = strikeDamage(chapter(), attacker, defender, auraDef(defender));
  attacker.chargeBonus = 0;
  dealDamage(attacker, defender, dmg, attacker.range[1] > 1 ? 'shoots' : 'strikes');
  if (defender.hp > 0 && canCounter(chapter(), defender, attacker)) {
    const back = strikeDamage(chapter(), defender, attacker, auraDef(attacker));
    dealDamage(defender, attacker, back, 'counters');
  }
  attacker.hasActed = true;
  attacker.hasMoved = true;
  afterAction(attacker);
}

function useSpecial(u) {
  if (!u || u.side !== 'hero' || u.cooldown > 0 || u.hasActed || state.phase !== 'player') return;
  if (u.cls === 'mage' && !state.specialArmed) {
    if (!targetsInRange(u).length) return;
    state.specialArmed = true;
    addLog(`${who(u)} gathers ember — click an enemy in range for Ember Nova.`, 'sys');
    refresh();
    return;
  }
  u.cooldown = 3;
  if (u.cls === 'knight') {
    u.braced = true;
    const healed = Math.min(4, u.maxHp - u.hp);
    u.hp += healed;
    floater(u, 'Shield Wall', '#9cc8f5');
    addLog(`${who(u)} raises Shield Wall${healed ? ` and recovers ${healed} HP` : ''}.`);
    u.hasActed = true; u.hasMoved = true;
  } else if (u.cls === 'archer') {
    const targets = targetsInRange(u);
    if (!targets.length) { u.cooldown = 0; return; }
    addLog(`${who(u)} looses a Piercing Volley at ${targets.length} ${targets.length === 1 ? 'enemy' : 'enemies'}!`);
    for (const t of targets) dealDamage(u, t, 6, 'pierces');
    u.hasActed = true; u.hasMoved = true;
  } else if (u.cls === 'rider') {
    u.chargeBonus = 4;
    u.hasMoved = false;
    u.moveLeft = 3;
    floater(u, 'Gale Charge', '#8fe8dc');
    addLog(`${who(u)} spurs into a Gale Charge: +3 move, +4 on the next strike.`);
    select(u);
    return;
  } else if (u.cls === 'cleric') {
    const wounded = alive('hero').filter((h) => h.hp < h.maxHp).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (!wounded) { u.cooldown = 0; return; }
    const healed = Math.min(12, wounded.maxHp - wounded.hp);
    wounded.hp += healed;
    floater(wounded, '+' + healed, '#9fe870');
    beep(660, 0.12);
    addLog(`${who(u)} casts Mending Light on ${who(wounded)}: +${healed} HP.`);
    u.hasActed = true; u.hasMoved = true;
  }
  afterAction(u);
}

function castNova(u, target) {
  u.cooldown = 3;
  state.specialArmed = false;
  const caught = alive('foe').filter((f) => f === target || dist(f, target) === 1);
  addLog(`${who(u)} unleashes Ember Nova on ${who(target)} — ${caught.length} caught in the blast!`);
  for (const f of caught) dealDamage(u, f, 8, 'burns');
  u.hasActed = true; u.hasMoved = true;
  afterAction(u);
}

function afterAction(u) {
  state.reach = new Map();
  if (checkEnd()) { refresh(); return; }
  const next = alive('hero').find((h) => !h.hasActed);
  if (u.side === 'hero' && next && next !== u) select(next);
  else { state.selected = u.hp > 0 ? u : null; refresh(); }
}

function checkEnd() {
  if (state.phase === 'over') return true;
  if (alive('foe').length === 0) { victory(); return true; }
  if (alive('hero').length === 0) { defeat(); return true; }
  return false;
}

function victory() {
  state.phase = 'over';
  const heroesLeft = alive('hero').length;
  const stars = heroesLeft === 5 && state.round <= 7 ? 3 : heroesLeft >= 4 ? 2 : 1;
  addLog(`Victory in ${state.round} rounds — the map is clear.`, 'sys');
  beep(523, 0.15); setTimeout(() => beep(659, 0.15), 140); setTimeout(() => beep(784, 0.25), 280);
  const last = state.chapter === CHAPTERS.length - 1;
  showOverlay(`
    <div class="overlay-card">
      <div class="kicker">${last ? 'Campaign complete' : 'Chapter ' + (state.chapter + 1) + ' clear'}</div>
      <h2>Victory!</h2>
      <div class="stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
      <p>${last
        ? 'Varg’s banner burns. The ford, the ruins and the hills are free again — the Ember Banner flies over a quiet road home.'
        : `The Ashen warband is broken here. ${heroesLeft} of 5 heroes stand, ${state.round} rounds fought.`}</p>
      <div class="row">
        ${last ? '' : '<button class="primary big" id="ov-next">Next Chapter →</button>'}
        <button class="big" id="ov-again">${last ? 'Play Again' : 'Replay Chapter'}</button>
      </div>
    </div>`);
  const next = $('ov-next');
  if (next) next.onclick = () => startChapter(state.chapter + 1);
  $('ov-again').onclick = () => startChapter(last ? 0 : state.chapter);
}

function defeat() {
  state.phase = 'over';
  addLog('The banner falls…', 'sys');
  showOverlay(`
    <div class="overlay-card">
      <div class="kicker">Chapter ${state.chapter + 1} · ${chapter().title}</div>
      <h2>Defeat</h2>
      <p>All five heroes are down. Hold the bridge, screen your archers, and let Mira’s light keep Bram standing.</p>
      <div class="row"><button class="primary big" id="ov-retry">Try Again</button></div>
    </div>`);
  $('ov-retry').onclick = () => startChapter(state.chapter);
}

// ---------------------------------------------------------------- enemy phase
async function endTurn() {
  if (state.phase !== 'player' || state.busy) return;
  state.phase = 'enemy';
  state.selected = null; state.reach = new Map();
  addLog('Enemy phase — the Ashen warband moves.', 'sys');
  refresh();
  state.busy = true;
  for (const foe of [...alive('foe')].sort((a, b) => b.spd - a.spd)) {
    if (foe.hp <= 0 || state.phase === 'over') continue;
    state.acting = foe;
    foe.moveLeft = foe.move;
    refresh();
    await sleep(SHOT ? 0 : 420);
    enemyAct(foe);
    refresh();
    if (checkEnd()) break;
    await sleep(SHOT ? 0 : 420);
  }
  state.acting = null;
  state.busy = false;
  if (state.phase === 'over') { refresh(); return; }
  // New round: reset heroes, tick cooldowns, fort healing.
  state.round++;
  state.phase = 'player';
  for (const h of alive('hero')) {
    h.hasMoved = false; h.hasActed = false; h.moveLeft = h.move; h.braced = false;
    h.cooldown = Math.max(0, h.cooldown - 1);
    const heal = terrainAt(chapter(), h.x, h.y).heal;
    if (heal && h.hp < h.maxHp) {
      h.hp = Math.min(h.maxHp, h.hp + heal);
      floater(h, '+' + heal, '#9fe870');
      addLog(`${who(h)} rests at the fort: +${heal} HP.`);
    }
  }
  addLog(`Round ${state.round} — your move. ${alive('foe').length} enemies remain.`, 'sys');
  const first = alive('hero')[0];
  if (first) select(first); else refresh();
}

function enemyAct(foe) {
  const heroes = alive('hero');
  if (!heroes.length) return;
  const reach = reachable(chapter(), state.units, foe);
  const spots = [{ x: foe.x, y: foe.y, cost: 0 }, ...reach.values()];
  let best = null;
  for (const spot of spots) {
    const ground = terrainAt(chapter(), spot.x, spot.y).def;
    const prey = heroes.filter((h) => inRange(chapter(), foe, spot.x, spot.y, h));
    let score;
    if (prey.length) {
      // Prefer a kill, then the weakest hero, then raw damage; keep good ground.
      const target = prey.sort((a, b) => a.hp - b.hp)[0];
      const probe = { ...foe, x: spot.x, y: spot.y };
      const dmg = strikeDamage(chapter(), probe, target, auraDef(target));
      score = 100 + dmg * 3 + (dmg >= target.hp ? 60 : 0) + (target.maxHp - target.hp) * 0.4 + ground * 2 - spot.cost * 0.1;
      if (!best || score > best.score) best = { spot, target, score };
    } else {
      const nearest = Math.min(...heroes.map((h) => Math.abs(h.x - spot.x) + Math.abs(h.y - spot.y)));
      score = -nearest * 4 + ground * 2 - spot.cost * 0.1;
      if (!best || score > best.score) best = { spot, target: null, score };
    }
  }
  if (best && (best.spot.x !== foe.x || best.spot.y !== foe.y)) {
    foe.x = best.spot.x; foe.y = best.spot.y;
  }
  foe.hasMoved = true;
  if (best && best.target && best.target.hp > 0) {
    const dmg = strikeDamage(chapter(), foe, best.target, auraDef(best.target));
    dealDamage(foe, best.target, dmg, foe.range[1] > 1 ? 'hexes' : 'strikes');
    if (best.target.hp > 0 && canCounter(chapter(), best.target, foe)) {
      dealDamage(best.target, foe, strikeDamage(chapter(), best.target, foe, 0), 'counters');
    }
  }
  foe.hasActed = true;
}

// ---------------------------------------------------------------- input
function tileFromEvent(e) {
  const r = canvas.getBoundingClientRect();
  const x = Math.floor((e.clientX - r.left) / r.width * COLS);
  const y = Math.floor((e.clientY - r.top) / r.height * ROWS);
  return { x: Math.max(0, Math.min(COLS - 1, x)), y: Math.max(0, Math.min(ROWS - 1, y)) };
}

function clickTile(x, y) {
  if (state.phase !== 'player' || state.busy) return;
  state.cursor = { x, y };
  const clicked = unitAt(x, y);
  const sel = state.selected;
  if (sel && sel.side === 'hero' && !sel.hasActed && clicked && clicked.side === 'foe') {
    if (state.specialArmed && inRange(chapter(), sel, sel.x, sel.y, clicked)) { castNova(sel, clicked); return; }
    if (targetsInRange(sel).includes(clicked)) { attack(sel, clicked); return; }
  }
  if (sel && sel.side === 'hero' && !sel.hasMoved && !sel.hasActed && state.reach.has(key(x, y))) {
    const node = state.reach.get(key(x, y));
    sel.x = x; sel.y = y;
    sel.moveLeft = Math.max(0, sel.moveLeft - node.cost);
    sel.hasMoved = true;
    state.reach = new Map();
    beep(440, 0.05);
    addLog(`${who(sel)} moves to ${terrainAt(chapter(), x, y).name.toLowerCase()} ground.`);
    if (!targetsInRange(sel).length && sel.cooldown > 0) { /* still may wait */ }
    refresh();
    return;
  }
  if (clicked) { select(clicked); return; }
  state.selected = null; state.reach = new Map(); state.specialArmed = false;
  refresh();
}

canvas.addEventListener('click', (e) => { const t = tileFromEvent(e); clickTile(t.x, t.y); });
canvas.addEventListener('mousemove', (e) => { state.hover = tileFromEvent(e); refreshPanels(); });
canvas.addEventListener('mouseleave', () => { state.hover = null; refreshPanels(); });

document.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'h') { toggleHelp(); return; }
  if (!$('help').hidden) { if (k === 'escape') toggleHelp(false); return; }
  if (state.phase !== 'player') return;
  const moves = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
  if (moves[k]) {
    e.preventDefault();
    state.cursor.x = Math.max(0, Math.min(COLS - 1, state.cursor.x + moves[k][0]));
    state.cursor.y = Math.max(0, Math.min(ROWS - 1, state.cursor.y + moves[k][1]));
    state.hover = { ...state.cursor };
    refreshPanels();
  } else if (k === 'enter' || k === ' ') {
    e.preventDefault();
    clickTile(state.cursor.x, state.cursor.y);
  } else if (k === 'tab') {
    e.preventDefault();
    const ready = alive('hero').filter((h) => !h.hasActed);
    if (ready.length) {
      const i = ready.indexOf(state.selected);
      select(ready[(i + 1) % ready.length]);
    }
  } else if (k === 'e') endTurn();
  else if (k === 'escape') { state.selected = null; state.reach = new Map(); state.specialArmed = false; refresh(); }
});

$('btn-end').onclick = endTurn;
$('btn-restart').onclick = () => { if (state.phase !== 'title') startChapter(state.chapter); };
$('btn-help').onclick = () => toggleHelp();
$('btn-close-help').onclick = () => toggleHelp(false);
$('btn-sound').onclick = () => {
  state.sound = !state.sound;
  $('btn-sound').textContent = 'Sound: ' + (state.sound ? 'On' : 'Off');
  if (state.sound) beep(660, 0.08);
};
$('btn-wait').onclick = () => {
  const u = state.selected;
  if (u && u.side === 'hero' && !u.hasActed) { u.hasActed = true; u.hasMoved = true; addLog(`${who(u)} waits.`); afterAction(u); }
};
$('btn-cancel').onclick = () => { state.selected = null; state.reach = new Map(); state.specialArmed = false; refresh(); };
$('btn-special').onclick = () => useSpecial(state.selected);

function toggleHelp(force) {
  const el = $('help');
  el.hidden = force !== undefined ? !force : !el.hidden;
}

let audio = null;
function beep(freq, secs) {
  if (!state.sound) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.12, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + secs);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + secs);
  } catch { /* sound is optional */ }
}

// ---------------------------------------------------------------- overlays
function showOverlay(html) { const o = $('overlay'); o.innerHTML = html; o.hidden = false; }
function hideOverlay() { const o = $('overlay'); o.hidden = true; o.innerHTML = ''; }

function showTitle() {
  state.phase = 'title';
  showOverlay(`
    <div class="overlay-card">
      <div class="kicker">A turn-based tactics tale in three maps</div>
      <h2>Ember Banner<br>Tactics</h2>
      <p>Five heroes. One banner. The Ashen warband holds the ford, the bell ruins and the cinder hills.
      Move on blue, strike on red, mind the forests and hills — and bring everyone home.</p>
      <div class="diff-row" id="diff-row">
        <button data-d="story">Story</button>
        <button data-d="normal" class="sel">Normal</button>
        <button data-d="hard">Hard</button>
      </div>
      <div class="row"><button class="primary big" id="ov-start">Raise the Banner</button></div>
      <p style="font-size:13px;color:#cbb28c;margin-top:12px">Mouse or keyboard · Tab cycles heroes · E ends turn · H for help</p>
    </div>`);
  $('diff-row').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.difficulty = b.dataset.d;
    for (const x of $('diff-row').children) x.classList.toggle('sel', x === b);
  });
  $('ov-start').onclick = () => startChapter(0);
}

// ---------------------------------------------------------------- panels
function refresh() { refreshPanels(); }
function refreshPanels() {
  const phaseEl = $('phase-box');
  const label = { title: 'Ember Banner', player: 'Player Phase', enemy: 'Enemy Phase', over: 'Battle Over' }[state.phase];
  $('phase-label').textContent = label;
  $('round-label').textContent = `Round ${state.round} · ${alive('hero').length} heroes · ${alive('foe').length} enemies left`;
  phaseEl.classList.toggle('enemy', state.phase === 'enemy');
  $('btn-end').disabled = state.phase !== 'player' || state.busy;

  // Turn order ribbon: everyone alive, fastest first.
  const order = [...alive()].sort((a, b) => b.spd - a.spd || (a.side === 'hero' ? -1 : 1));
  $('turn-order').innerHTML = order.map((u) => {
    const current = u === state.selected || u === state.acting;
    const acted = u.side === 'hero' ? u.hasActed : state.phase === 'enemy' && u.hasActed;
    return `<li class="${u.side} ${acted ? 'acted' : ''} ${current ? 'current' : ''}">
      <span class="dot">${u.glyph}</span>${u.name}<span class="spd">SPD ${u.spd}${acted ? ' ✓' : ''}</span></li>`;
  }).join('');

  // Unit detail: selected unit, else hovered unit, else cursor tile.
  const hoverUnit = state.hover ? unitAt(state.hover.x, state.hover.y) : null;
  const shown = state.selected || hoverUnit;
  const detail = $('unit-detail');
  if (shown) {
    const [lo, hi] = rangeFrom(chapter(), shown, shown.x, shown.y);
    const pct = Math.round(shown.hp / shown.maxHp * 100);
    const barCls = pct <= 30 ? 'crit' : pct <= 55 ? 'low' : '';
    const ground = terrainAt(chapter(), shown.x, shown.y);
    detail.innerHTML = `
      <div class="unit-head"><span class="uname">${shown.name}</span><span class="uclass">${shown.label}</span>
        <span class="uside ${shown.side}">${shown.side === 'hero' ? 'EMBER BANNER' : 'ASHEN WARBAND'}</span></div>
      <div class="hpbar ${barCls}"><div style="width:${pct}%"></div><span>HP ${shown.hp} / ${shown.maxHp}</span></div>
      <div class="stat-grid">
        <div><b>${shown.move}</b><small>Move</small></div>
        <div><b>${lo}–${hi}</b><small>Range</small></div>
        <div><b>${shown.atk}</b><small>Attack</small></div>
        <div><b>${shown.def}</b><small>Defence</small></div>
      </div>
      ${shown.ability ? `<div class="ability"><b>${shown.ability}</b> — ${shown.abilityText}${shown.cooldown ? ` <i>(ready in ${shown.cooldown})</i>` : ''}</div>` : ''}
      <div class="tile-line">Standing on ${ground.name.toLowerCase()}${ground.def ? ` (+${ground.def} defence)` : ''}${ground.heal ? `, heals ${ground.heal}/round` : ''} · speed ${shown.spd}${shown.hasActed && shown.side === 'hero' ? ' · has acted ✓' : ''}</div>`;
  } else if (state.hover) {
    const t = terrainAt(chapter(), state.hover.x, state.hover.y);
    detail.innerHTML = `<div class="unit-head"><span class="uname">${t.name}</span></div>
      <div class="tile-line">${Number.isFinite(t.cost) ? `Movement cost ${t.cost}` : 'Impassable'}${t.def ? ` · +${t.def} defence` : ''}${t.rangeBonus ? ' · +1 range for ranged units' : ''}${t.heal ? ` · heals ${t.heal} HP a round` : ''}. Select a blue hero to move and fight.</div>`;
  }

  if (!shown && !state.hover) {
    detail.textContent = 'Select a blue unit to see its move, range and ability.';
  }

  // Action buttons.
  const sel = state.selected;
  const canAct = sel && sel.side === 'hero' && state.phase === 'player' && !sel.hasActed && !state.busy;
  const specialBtn = $('btn-special');
  if (sel && sel.ability) {
    specialBtn.textContent = state.specialArmed ? 'Click a target…' :
      sel.cooldown ? `${sel.ability} (${sel.cooldown})` : `✦ ${sel.ability}`;
  } else specialBtn.textContent = 'Special';
  specialBtn.disabled = !canAct || !sel.ability || sel.cooldown > 0 ||
    (sel.cls === 'archer' && !targetsInRange(sel).length) ||
    (sel.cls === 'mage' && !targetsInRange(sel).length) ||
    (sel.cls === 'cleric' && !alive('hero').some((h) => h.hp < h.maxHp));
  $('btn-wait').disabled = !canAct;
  $('btn-cancel').disabled = !sel;

  // Forecast.
  const fc = $('forecast');
  const foe = hoverUnit && hoverUnit.side === 'foe' ? hoverUnit : null;
  if (sel && sel.side === 'hero' && foe && !sel.hasActed) {
    if (inRange(chapter(), sel, sel.x, sel.y, foe)) {
      const dmg = strikeDamage(chapter(), sel, foe, 0);
      const counter = foe.hp > dmg && canCounter(chapter(), foe, sel)
        ? strikeDamage(chapter(), foe, sel, auraDef(sel)) : 0;
      fc.innerHTML = `<div class="vs"><span><b>${sel.name}</b> → <b>${foe.name}</b></span>
        <span class="dmg">${dmg} damage</span></div>
        <div class="vs"><span>${foe.name}: ${foe.hp} → ${Math.max(0, foe.hp - dmg)} HP</span>
        <span>${dmg >= foe.hp ? '<span class="kill">Defeats them!</span>' : counter ? `Counter: ${counter}` : 'No counter'}</span></div>
        <div class="tile-line">Click ${foe.name} to attack.</div>`;
    } else {
      const d = dist(sel, foe);
      const [lo, hi] = rangeFrom(chapter(), sel, sel.x, sel.y);
      fc.innerHTML = `<b>${foe.name}</b> is ${d} tiles away — ${sel.name} strikes at range ${lo}–${hi}. Move closer${lo > 1 ? ', but not adjacent' : ''}.`;
    }
  } else if (sel && sel.side === 'hero' && !sel.hasActed) {
    const targets = targetsInRange(sel);
    fc.innerHTML = targets.length
      ? `In range: ${targets.map((t) => `<b>${t.name}</b> (${strikeDamage(chapter(), sel, t, 0)} dmg)`).join(', ')}. Click a red enemy to attack.`
      : `${sel.name} has no enemy in range yet. Blue tiles are reachable moves; red tiles show attack range.`;
  } else if (foe) {
    fc.innerHTML = `<b>${foe.name}</b> the ${foe.label}: HP ${foe.hp}/${foe.maxHp}, move ${foe.move}, range ${foe.range[0]}–${foe.range[1]}, attack ${foe.atk}. Select a hero to plan against them.`;
  } else {
    fc.textContent = 'Hover or target an enemy in range to preview damage.';
  }
}

// ---------------------------------------------------------------- canvas art
function hash(x, y, salt = 0) {
  let n = (x * 374761393 + y * 668265263 + salt * 974634211) >>> 0;
  n = (n ^ (n >> 13)) >>> 0;
  return ((n * 1274126177) >>> 0) / 4294967295;
}

function drawTile(x, y, t) {
  const px = x * TILE, py = y * TILE;
  const c = terrainChar(chapter(), x, y);
  const alt = (x + y) % 2 === 0;
  const bases = {
    '.': alt ? '#7d9c52' : '#74934b', 'f': alt ? '#5f8446' : '#587c40', 'h': '#a08b5a',
    '~': '#3e6f9e', '=': '#8a6a44', '#': '#6d6a72', 'F': '#9b8a72', 'r': '#b39a6d',
  };
  ctx.fillStyle = bases[c];
  ctx.fillRect(px, py, TILE, TILE);
  // speckles for texture
  for (let i = 0; i < 5; i++) {
    const sx = px + 6 + hash(x, y, i) * (TILE - 12), sy = py + 6 + hash(y, x, i + 9) * (TILE - 12);
    ctx.fillStyle = c === '~' ? 'rgba(255,255,255,.16)' : 'rgba(0,0,0,.10)';
    ctx.beginPath(); ctx.ellipse(sx, sy, 3.2, 1.7, hash(x, y, i + 3) * 3, 0, 7); ctx.fill();
  }
  if (c === 'f') {
    for (const [ox, oy, s] of [[18, 40, 1], [42, 34, 1.25], [30, 50, 0.85]]) {
      ctx.fillStyle = '#4a3520';
      ctx.fillRect(px + ox - 2, py + oy, 4, 9 * s);
      ctx.fillStyle = '#2f5d33';
      ctx.beginPath();
      ctx.moveTo(px + ox, py + oy - 26 * s);
      ctx.lineTo(px + ox - 12 * s, py + oy + 2);
      ctx.lineTo(px + ox + 12 * s, py + oy + 2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#3c7442';
      ctx.beginPath();
      ctx.moveTo(px + ox, py + oy - 26 * s);
      ctx.lineTo(px + ox - 8 * s, py + oy - 8 * s);
      ctx.lineTo(px + ox + 8 * s, py + oy - 8 * s);
      ctx.closePath(); ctx.fill();
    }
  } else if (c === 'h') {
    ctx.strokeStyle = 'rgba(90,70,40,.75)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (const [ox, oy, r] of [[22, 44, 13], [44, 38, 10]]) {
      ctx.beginPath(); ctx.arc(px + ox, py + oy, r, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    }
    ctx.fillStyle = '#7d6a45';
    ctx.beginPath(); ctx.moveTo(px + 30, py + 14); ctx.lineTo(px + 38, py + 26); ctx.lineTo(px + 22, py + 26); ctx.closePath(); ctx.fill();
  } else if (c === '~') {
    ctx.strokeStyle = 'rgba(210,235,255,.55)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const wy = py + 16 + i * 16 + Math.sin(t / 700 + x + i) * 1.6;
      ctx.beginPath();
      ctx.moveTo(px + 8, wy);
      ctx.quadraticCurveTo(px + 20, wy - 5, px + 32, wy);
      ctx.quadraticCurveTo(px + 44, wy + 5, px + 56, wy);
      ctx.stroke();
    }
  } else if (c === '=') {
    ctx.fillStyle = '#77572f';
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 3, py + 5 + i * 15, TILE - 6, 11);
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 3, py + 14 + i * 15, TILE - 6, 2);
    ctx.fillStyle = '#5d4426';
    ctx.fillRect(px + 2, py, 5, TILE); ctx.fillRect(px + TILE - 7, py, 5, TILE);
  } else if (c === '#') {
    ctx.fillStyle = '#7b7882'; ctx.fillRect(px + 3, py + 8, TILE - 6, TILE - 14);
    ctx.fillStyle = '#8d8a94';
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 5 + i * 15, py + 2, 11, 12);
    ctx.strokeStyle = 'rgba(30,28,36,.5)'; ctx.lineWidth = 1.6;
    for (let r = 0; r < 3; r++) {
      ctx.beginPath(); ctx.moveTo(px + 3, py + 26 + r * 13); ctx.lineTo(px + TILE - 3, py + 26 + r * 13); ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const bx = px + 16 + i * 16 + (r % 2) * 8;
        ctx.beginPath(); ctx.moveTo(bx, py + 13 + r * 13); ctx.lineTo(bx, py + 26 + r * 13); ctx.stroke();
      }
    }
  } else if (c === 'F') {
    ctx.strokeStyle = '#6e5c42'; ctx.lineWidth = 3;
    ctx.strokeRect(px + 7, py + 7, TILE - 14, TILE - 14);
    ctx.fillStyle = '#b44a1c';
    ctx.beginPath();
    ctx.moveTo(px + 32, py + 12); ctx.lineTo(px + 46, py + 18); ctx.lineTo(px + 32, py + 25);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#4a3520'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(px + 32, py + 10); ctx.lineTo(px + 32, py + 52); ctx.stroke();
  } else if (c === 'r') {
    ctx.fillStyle = 'rgba(120,95,60,.5)';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.ellipse(px + 10 + hash(x, y, i + 20) * 44, py + 10 + hash(y, x, i + 30) * 44, 4.5, 2.6, 0, 0, 7);
      ctx.fill();
    }
  }
  ctx.strokeStyle = 'rgba(28,20,14,.28)'; ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
}

function drawUnit(u, t) {
  const cx = u.x * TILE + TILE / 2, cy = u.y * TILE + TILE / 2;
  const boss = u.cls === 'warlord';
  const s = boss ? 1.22 : 1;
  const spent = u.side === 'hero' && u.hasActed && state.phase === 'player';
  ctx.save();
  if (spent) ctx.globalAlpha = 0.55;
  // shadow + side ring
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.beginPath(); ctx.ellipse(cx, cy + 21 * s, 19 * s, 6.5 * s, 0, 0, 7); ctx.fill();
  ctx.lineWidth = 3.4;
  ctx.strokeStyle = u.side === 'hero' ? '#57a6f0' : '#f0644a';
  ctx.beginPath(); ctx.ellipse(cx, cy + 20 * s, 19 * s, 6.5 * s, 0, 0, 7); ctx.stroke();
  // cloak / body
  ctx.fillStyle = u.colour;
  ctx.beginPath();
  ctx.moveTo(cx - 15 * s, cy + 20 * s);
  ctx.quadraticCurveTo(cx - 13 * s, cy - 4 * s, cx - 7 * s, cy - 11 * s);
  ctx.lineTo(cx + 7 * s, cy - 11 * s);
  ctx.quadraticCurveTo(cx + 13 * s, cy - 4 * s, cx + 15 * s, cy + 20 * s);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.16)';
  ctx.beginPath();
  ctx.moveTo(cx - 15 * s, cy + 20 * s);
  ctx.quadraticCurveTo(cx - 13 * s, cy - 4 * s, cx - 7 * s, cy - 11 * s);
  ctx.lineTo(cx - 1 * s, cy - 11 * s);
  ctx.lineTo(cx - 4 * s, cy + 20 * s);
  ctx.closePath(); ctx.fill();
  // belt + accent sash
  ctx.fillStyle = u.accent;
  ctx.fillRect(cx - 10 * s, cy + 8 * s, 20 * s, 3.4 * s);
  // head
  ctx.fillStyle = u.side === 'hero' ? '#f2c79b' : '#c99a78';
  ctx.beginPath(); ctx.arc(cx, cy - 17 * s, 8.6 * s, 0, 7); ctx.fill();
  // hair / hood / horns by class
  ctx.fillStyle = boss ? '#2b1a12' : u.colour;
  ctx.beginPath(); ctx.arc(cx, cy - 19.5 * s, 8.8 * s, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  if (boss) {
    ctx.strokeStyle = '#e8dcc4'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    for (const d of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + d * 7 * s, cy - 24 * s);
      ctx.quadraticCurveTo(cx + d * 15 * s, cy - 30 * s, cx + d * 14 * s, cy - 18 * s);
      ctx.stroke();
    }
  }
  // eyes
  ctx.fillStyle = '#241a12';
  ctx.beginPath(); ctx.arc(cx - 3 * s, cy - 16.5 * s, 1.25 * s, 0, 7); ctx.arc(cx + 3 * s, cy - 16.5 * s, 1.25 * s, 0, 7); ctx.fill();
  // weapon / class emblem
  ctx.lineCap = 'round';
  const wx = cx + 15 * s, wy = cy + 2 * s;
  if (u.cls === 'knight' || u.cls === 'raider' || u.cls === 'warlord') {
    ctx.strokeStyle = '#e9eef4'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(wx, wy + 8 * s); ctx.lineTo(wx + 7 * s, wy - 14 * s); ctx.stroke();
    ctx.strokeStyle = '#8a6a44'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(wx - 3 * s, wy + 4 * s); ctx.lineTo(wx + 4 * s, wy + 9 * s); ctx.stroke();
    if (u.cls === 'knight') { // shield
      ctx.fillStyle = '#d7e7f7';
      ctx.beginPath();
      ctx.moveTo(cx - 19 * s, cy - 6 * s); ctx.lineTo(cx - 8 * s, cy - 6 * s);
      ctx.lineTo(cx - 8 * s, cy + 8 * s); ctx.quadraticCurveTo(cx - 13.5 * s, cy + 16 * s, cx - 19 * s, cy + 8 * s);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#b44a1c';
      ctx.beginPath(); ctx.arc(cx - 13.5 * s, cy + 2 * s, 3.4 * s, 0, 7); ctx.fill();
    }
  } else if (u.cls === 'archer' || u.cls === 'skitter') {
    ctx.strokeStyle = '#6e4a26'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.arc(wx - 2 * s, wy - 2 * s, 13 * s, -1.25, 1.25); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1.4;
    const a = 1.25;
    ctx.beginPath();
    ctx.moveTo(wx - 2 * s + Math.cos(-a) * 13 * s, wy - 2 * s + Math.sin(-a) * 13 * s);
    ctx.lineTo(wx - 2 * s + Math.cos(a) * 13 * s, wy - 2 * s + Math.sin(a) * 13 * s);
    ctx.stroke();
  } else if (u.cls === 'mage' || u.cls === 'hexer' || u.cls === 'cleric') {
    ctx.strokeStyle = '#6e4a26'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(wx, wy + 14 * s); ctx.lineTo(wx + 3 * s, wy - 16 * s); ctx.stroke();
    const glow = u.cls === 'cleric' ? '#ffe9a0' : u.cls === 'mage' ? '#ff9a3c' : '#b79aff';
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(wx + 3.6 * s, wy - 19 * s, (4.6 + Math.sin(t / 300 + u.x) * 0.7) * s, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.beginPath(); ctx.arc(wx + 2.4 * s, wy - 20.4 * s, 1.7 * s, 0, 7); ctx.fill();
  } else if (u.cls === 'rider') {
    ctx.strokeStyle = '#e9eef4'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(wx - 2 * s, wy + 12 * s); ctx.lineTo(wx + 8 * s, wy - 18 * s); ctx.stroke();
    ctx.fillStyle = '#8fe8dc';
    ctx.beginPath();
    ctx.moveTo(wx + 8 * s, wy - 18 * s); ctx.lineTo(wx + 15 * s, wy - 12 * s); ctx.lineTo(wx + 6 * s, wy - 10 * s);
    ctx.closePath(); ctx.fill();
  } else if (u.cls === 'brute') {
    ctx.strokeStyle = '#6e4a26'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(wx - 2 * s, wy + 12 * s); ctx.lineTo(wx + 5 * s, wy - 10 * s); ctx.stroke();
    ctx.fillStyle = '#9aa0a8';
    ctx.beginPath(); ctx.ellipse(wx + 7 * s, wy - 13 * s, 7 * s, 5.4 * s, 0.6, 0, 7); ctx.fill();
  }
  // class badge
  ctx.fillStyle = u.side === 'hero' ? '#1f4d7a' : '#7a2718';
  ctx.beginPath(); ctx.arc(cx - 17 * s, cy + 17 * s, 8.4, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 10.5px Georgia, serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(u.glyph, cx - 17 * s, cy + 17.6 * s);
  ctx.restore();

  // HP bar
  const w = 46, pct = Math.max(0, u.hp / u.maxHp);
  ctx.fillStyle = 'rgba(10,6,4,.72)';
  ctx.fillRect(cx - w / 2 - 1, cy - 34 * s, w + 2, 7);
  ctx.fillStyle = pct > 0.55 ? '#6fce4a' : pct > 0.3 ? '#f0a04a' : '#ef5a4a';
  ctx.fillRect(cx - w / 2, cy - 33 * s, w * pct, 5);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 9.5px Georgia, serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 3;
  ctx.fillText(`${u.hp}`, cx, cy - 29.6 * s);
  ctx.shadowBlur = 0;
  // name for heroes and the boss
  if (u.side === 'hero' || boss) {
    ctx.font = 'bold 11px Georgia, serif';
    ctx.fillStyle = '#fff6ea';
    ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = 4;
    ctx.fillText(u.name, cx, cy + 31);
    ctx.shadowBlur = 0;
  }
}

function draw(t) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) drawTile(x, y, t);

  const sel = state.selected;
  // attack-range tiles (red) under move tiles (blue)
  if (sel && sel.side === 'hero' && state.phase === 'player' && !sel.hasActed) {
    ctx.fillStyle = 'rgba(230,60,45,.34)';
    for (const tile of attackTiles(chapter(), sel)) {
      if (tile.x === sel.x && tile.y === sel.y) continue;
      ctx.fillRect(tile.x * TILE + 1, tile.y * TILE + 1, TILE - 2, TILE - 2);
    }
    ctx.strokeStyle = 'rgba(255,110,90,.55)'; ctx.lineWidth = 1.4;
    for (const tile of attackTiles(chapter(), sel)) ctx.strokeRect(tile.x * TILE + 1.5, tile.y * TILE + 1.5, TILE - 3, TILE - 3);
  }
  if (state.reach.size) {
    ctx.fillStyle = 'rgba(64,140,255,.42)';
    for (const node of state.reach.values()) ctx.fillRect(node.x * TILE + 1, node.y * TILE + 1, TILE - 2, TILE - 2);
    ctx.strokeStyle = 'rgba(150,200,255,.8)'; ctx.lineWidth = 1.6;
    for (const node of state.reach.values()) ctx.strokeRect(node.x * TILE + 1.5, node.y * TILE + 1.5, TILE - 3, TILE - 3);
  }
  // path preview to hovered reachable tile
  if (state.hover && state.reach.has(key(state.hover.x, state.hover.y))) {
    const path = pathTo(state.reach.get(key(state.hover.x, state.hover.y)));
    ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.setLineDash([1, 9]);
    ctx.beginPath();
    path.forEach((p, i) => {
      const cx = p.x * TILE + TILE / 2, cy = p.y * TILE + TILE / 2;
      if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
    });
    ctx.stroke(); ctx.setLineDash([]);
    const end = path[path.length - 1];
    ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 3;
    ctx.strokeRect(end.x * TILE + 3, end.y * TILE + 3, TILE - 6, TILE - 6);
  }
  // targetable enemies get a pulsing red ring
  if (sel && sel.side === 'hero' && state.phase === 'player') {
    for (const foe of targetsInRange(sel)) {
      const cx = foe.x * TILE + TILE / 2, cy = foe.y * TILE + TILE / 2;
      ctx.strokeStyle = `rgba(255,70,50,${0.65 + Math.sin(t / 220) * 0.3})`;
      ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.arc(cx, cy + 2, 27 + Math.sin(t / 220) * 2, 0, 7); ctx.stroke();
    }
  }
  // units, back row first
  for (const u of [...alive()].sort((a, b) => a.y - b.y)) drawUnit(u, t);
  // selected ring
  if (sel && sel.hp > 0) {
    const cx = sel.x * TILE + TILE / 2, cy = sel.y * TILE + TILE / 2;
    ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 3.6;
    ctx.beginPath(); ctx.arc(cx, cy + 2, 29 + Math.sin(t / 260) * 1.8, 0, 7); ctx.stroke();
    ctx.fillStyle = '#ffd75e';
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy - 44); ctx.lineTo(cx + 7, cy - 44); ctx.lineTo(cx, cy - 35);
    ctx.closePath(); ctx.fill();
  }
  // keyboard cursor corners
  if (state.phase === 'player') {
    const { x, y } = state.cursor, px = x * TILE, py = y * TILE, L = 15;
    ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (const [cx, cy, dx, dy] of [[px + 3, py + 3, 1, 1], [px + TILE - 3, py + 3, -1, 1], [px + 3, py + TILE - 3, 1, -1], [px + TILE - 3, py + TILE - 3, -1, -1]]) {
      ctx.beginPath(); ctx.moveTo(cx + dx * L, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + dy * L); ctx.stroke();
    }
  }
  // floating combat text
  const now = performance.now();
  state.floaters = state.floaters.filter((f) => f.sticky || now - f.born < 1300);
  for (const f of state.floaters) {
    const age = f.sticky ? 0.35 : (now - f.born) / 1300;
    ctx.globalAlpha = f.sticky ? 1 : 1 - age * age;
    ctx.font = 'bold 21px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = 5;
    ctx.fillStyle = f.colour;
    ctx.fillText(f.text, f.x * TILE + TILE / 2, f.y * TILE + 2 - age * 30);
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }
  requestAnimationFrame(draw);
}

// ---------------------------------------------------------------- screenshot states
// Deterministic staged positions for the four dossier screenshots (?shot=...).
function place(name, x, y, hp) {
  const u = state.units.find((v) => v.name === name);
  if (u) { u.x = x; u.y = y; if (hp !== undefined) u.hp = hp; }
  return u;
}
function stageShot(name) {
  startChapter(0);
  state.log = []; $('log').innerHTML = '';
  if (name === 'move') {
    // Lyra on the west bank: blue move field, red 2–3 range ring over the bridge and raiders.
    place('Bram', 4, 3); place('Lyra', 5, 3); place('Selin', 4, 6); place('Tova', 3, 2); place('Mira', 3, 5);
    state.round = 2;
    addLog('Round 2 — Lyra holds the west bank. Blue: move. Red: bow range 2–3.', 'sys');
    addLog(`${who(state.units[3])} scouts the north ford. The warband waits across the bridge.`);
    state.hover = { x: 6, y: 3 };
    select(state.units.find((u) => u.name === 'Lyra'));
  } else if (name === 'detail') {
    // Bram face to face with the brute: turn order, unit detail and forecast all populated.
    place('Bram', 8, 4, 27); place('Lyra', 4, 1); place('Selin', 5, 6); place('Tova', 5, 3); place('Mira', 7, 4); place('Molg', 9, 4, 31);
    state.units.find((u) => u.name === 'Lyra').hasActed = true;
    state.units.find((u) => u.name === 'Lyra').hasMoved = true;
    state.round = 3;
    addLog('Round 3 — Bram crosses the bridge and meets the brute head-on.', 'sys');
    addLog(`${who(state.units[1])} shoots ${who(state.units.find((u) => u.name === 'Molg'))} for <b>7</b>. (31/38 HP)`);
    state.hover = { x: 9, y: 4 };
    select(state.units.find((u) => u.name === 'Bram'));
  } else if (name === 'battle') {
    // Mid-battle on the east bank: wounds both sides, Selin lining up a nova.
    place('Bram', 8, 4, 19); place('Lyra', 5, 2, 22); place('Selin', 8, 5, 14);
    place('Tova', 9, 2, 21); place('Mira', 7, 4, 23);
    place('Ghor', 8, 3, 13); place('Molg', 9, 4, 24); place('Ilsa', 10, 6, 19);
    state.units.find((u) => u.name === 'Bram').hasActed = true;
    state.units.find((u) => u.name === 'Bram').hasMoved = true;
    state.round = 4;
    addLog('Round 4 — the fight spills onto the east bank.', 'sys');
    addLog(`${who(state.units[0])} strikes ${who(state.units.find((u) => u.name === 'Molg'))} for <b>9</b>. (24/38 HP)`);
    addLog(`${who(state.units.find((u) => u.name === 'Ghor'))} strikes ${who(state.units[0])} for <b>6</b>. (19/34 HP)`);
    addLog(`${who(state.units[4])} casts Mending Light on ${who(state.units[2])}: +12 HP.`);
    floater(state.units.find((u) => u.name === 'Molg'), '-9', '#ffd75e', true);
    floater(state.units[0], '-6', '#ff8a70', true);
    state.hover = { x: 9, y: 4 };
    select(state.units.find((u) => u.name === 'Selin'));
  } else if (name === 'victory') {
    place('Bram', 9, 4, 26); place('Lyra', 8, 2, 22); place('Selin', 8, 6, 17);
    place('Tova', 10, 3, 24); place('Mira', 9, 5, 23);
    for (const f of alive('foe')) f.hp = 0;
    state.round = 6;
    addLog('The last raider falls. The ford is free.', 'sys');
    state.selected = state.units[0]; state.reach = new Map();
    victory();
    refresh();
  }
}

// ---------------------------------------------------------------- boot
if (SHOT && ['move', 'detail', 'battle', 'victory'].includes(SHOT)) {
  stageShot(SHOT);
} else {
  startChapter(0);
  showTitle();
  refresh();
}
requestAnimationFrame(draw);
