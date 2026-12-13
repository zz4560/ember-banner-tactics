// Ember Banner Tactics — static game data: terrain, unit classes and the three maps.
// Everything here is invented for this game: names, numbers and layouts are original.

export const COLS = 12;
export const ROWS = 9;
export const TILE = 64;

// Terrain keyed by the single letters used in the map strings below.
// cost: movement points to enter (Infinity = impassable). def: damage soaked by the occupant.
// rangeBonus: extra attack range for ranged units standing here. heal: HP regained each round.
export const TERRAIN = {
  '.': { name: 'Plain',  cost: 1,        def: 0, rangeBonus: 0, heal: 0 },
  'f': { name: 'Forest', cost: 2,        def: 2, rangeBonus: 0, heal: 0 },
  'h': { name: 'Hill',   cost: 2,        def: 1, rangeBonus: 1, heal: 0 },
  '~': { name: 'River',  cost: Infinity, def: 0, rangeBonus: 0, heal: 0 },
  '=': { name: 'Bridge', cost: 1,        def: 0, rangeBonus: 0, heal: 0 },
  '#': { name: 'Wall',   cost: Infinity, def: 0, rangeBonus: 0, heal: 0 },
  'F': { name: 'Fort',   cost: 1,        def: 2, rangeBonus: 0, heal: 3 },
  'r': { name: 'Road',   cost: 1,        def: 0, rangeBonus: 0, heal: 0 },
};

// Hero classes. range is [min, max] in Manhattan tiles. spd orders the turn-order ribbon.
export const HERO_CLASSES = {
  knight: {
    label: 'Knight', glyph: 'K', hp: 34, move: 4, atk: 11, def: 5, spd: 5, range: [1, 1],
    colour: '#3f74b5', accent: '#d7e7f7',
    ability: 'Shield Wall', abilityText: 'Brace: +4 defence and heal 4 HP. Adjacent allies take 2 less damage.',
  },
  archer: {
    label: 'Archer', glyph: 'A', hp: 22, move: 5, atk: 10, def: 2, spd: 8, range: [2, 3],
    colour: '#4d8a4a', accent: '#e4f2cf',
    ability: 'Piercing Volley', abilityText: 'Shoot every enemy in range for 6 damage, ignoring terrain defence.',
  },
  mage: {
    label: 'Ember Mage', glyph: 'M', hp: 20, move: 4, atk: 13, def: 1, spd: 6, range: [2, 3],
    colour: '#8a4fa3', accent: '#f3ddff',
    ability: 'Ember Nova', abilityText: 'Blast the targeted enemy and every foe beside it for 8 damage.',
  },
  rider: {
    label: 'Gale Rider', glyph: 'R', hp: 27, move: 7, atk: 10, def: 3, spd: 10, range: [1, 1],
    colour: '#2e8f86', accent: '#d2f4ee',
    ability: 'Gale Charge', abilityText: 'Gain +3 movement this turn and +4 attack on the next strike.',
  },
  cleric: {
    label: 'Cleric', glyph: 'C', hp: 23, move: 5, atk: 7, def: 2, spd: 7, range: [1, 2],
    colour: '#c9a13b', accent: '#fff3cf',
    ability: 'Mending Light', abilityText: 'Heal the most wounded ally for 12 HP, wherever they stand.',
  },
};

export const HEROES = [
  { id: 'bram',  name: 'Bram',  cls: 'knight' },
  { id: 'lyra',  name: 'Lyra',  cls: 'archer' },
  { id: 'selin', name: 'Selin', cls: 'mage' },
  { id: 'tova',  name: 'Tova',  cls: 'rider' },
  { id: 'mira',  name: 'Mira',  cls: 'cleric' },
];

// The Ashen warband. The warlord is the boss: slow, huge, and the reason to focus fire.
export const FOE_CLASSES = {
  raider:  { label: 'Raider',   glyph: 'r', hp: 24, move: 5, atk: 9,  def: 2, spd: 7, range: [1, 1], colour: '#a03d2a', accent: '#f6d8cc' },
  brute:   { label: 'Brute',    glyph: 'b', hp: 38, move: 3, atk: 12, def: 4, spd: 3, range: [1, 1], colour: '#7c4a2d', accent: '#f0ddc4' },
  hexer:   { label: 'Hexer',    glyph: 'x', hp: 19, move: 4, atk: 11, def: 1, spd: 6, range: [2, 3], colour: '#5d4a8a', accent: '#e2d8ff' },
  skitter: { label: 'Skitter',  glyph: 's', hp: 17, move: 7, atk: 8,  def: 1, spd: 11, range: [1, 1], colour: '#6b7a35', accent: '#ecf2cf' },
  warlord: { label: 'Warlord',  glyph: 'W', hp: 52, move: 4, atk: 14, def: 5, spd: 4, range: [1, 1], colour: '#571f16', accent: '#ffb37a' },
};

// Three hand-made maps, 12 wide by 9 tall. Hero and foe starts are [x, y] tiles.
export const CHAPTERS = [
  {
    title: 'The Ford of Cinders',
    intro: 'Ashen raiders hold the river ford. Cross the bridge, use the woods, and drive them off.',
    objective: 'Objective: defeat the Ashen warband — every enemy on the map.',
    map: [
      '..f...~~..f.',
      '.ff.h.~~.hh.',
      '....f.~~....',
      '..r...==..f.',
      '.f.r..==.ff.',
      '....r.~~....',
      '.hh...~~.f..',
      '..f...~~..h.',
      '....f.~~....',
    ],
    heroes: [[1, 3], [0, 5], [1, 6], [0, 2], [2, 4]],
    foes: [
      ['raider', 8, 3], ['raider', 9, 5], ['skitter', 10, 2], ['hexer', 10, 6],
      ['brute', 9, 4], ['raider', 8, 6], ['skitter', 11, 4],
    ],
  },
  {
    title: 'Ruins of the Bell Tower',
    intro: 'The warband has fortified the old bell ruins. Walls funnel you in — hills give your archers reach.',
    objective: 'Objective: clear the ruins. The fort heals whoever holds it.',
    map: [
      '.f..##....f.',
      '..h.#..f..h.',
      '....#..##...',
      '.ff....#..f.',
      '..r..F....r.',
      '.f...##...f.',
      '...h.#..h...',
      '.ff..#....f.',
      '....r...r...',
    ],
    heroes: [[1, 4], [0, 6], [1, 7], [0, 2], [2, 5]],
    foes: [
      ['raider', 8, 3], ['brute', 9, 4], ['hexer', 10, 2], ['hexer', 10, 6],
      ['skitter', 8, 6], ['raider', 9, 1], ['brute', 10, 4], ['skitter', 11, 7],
    ],
  },
  {
    title: 'The Warlord’s Banner',
    intro: 'Varg the Ashen Warlord makes his stand below the cinder hills. End this, together.',
    objective: 'Objective: defeat Varg and his guard. Focus fire — he hits like a falling gate.',
    map: [
      '..f....f..h.',
      '.hh..ff.....',
      '....f....ff.',
      '.r....##....',
      '..r..F##.f..',
      '.r....##....',
      '....f....hh.',
      '.ff...f.....',
      '..h....f..f.',
    ],
    heroes: [[1, 3], [0, 5], [1, 6], [0, 1], [2, 4]],
    foes: [
      ['warlord', 9, 4], ['brute', 8, 3], ['brute', 8, 5], ['hexer', 10, 2],
      ['hexer', 10, 6], ['skitter', 9, 1], ['skitter', 9, 7], ['raider', 7, 4],
    ],
  },
];

export const FOE_NAMES = {
  raider: ['Ghor', 'Skaith', 'Rusk', 'Venn'],
  brute: ['Molg', 'Harka', 'Dren'],
  hexer: ['Ilsa', 'Morvain', 'Pell'],
  skitter: ['Nix', 'Tallow', 'Fen'],
  warlord: ['Varg'],
};
