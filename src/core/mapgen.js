// Weltgenerator: erzeugt aus einem ScenarioDef (wie im Android-Spiel: seed +
// ProceduralConfig) eine komplette Karte – Terrain, Städte, Minen, Objekte,
// Straßen inkl. Brücken über Wasser. Struktur bewusst am GameEngine.kt des
// Originals orientiert (townPositions, clearArea, placeMirrored, carveRoad),
// aber mit eigenem PRNG und für ein nahtloses 3D-Terrain optimiert.

import { Rng, ValueNoise, hashString } from './rng.js';
import { neighbors, hexDistance } from './hexmath.js';

// Terrain-IDs (Reihenfolge = DefaultContent.terrains)
export const T = {
  GRASS: 0, SAND: 1, FOREST: 2, HILLS: 3,
  MOUNTAIN: 4, WATER: 5, SWAMP: 6, SNOW: 7
};

export const TERRAIN_INFO = [
  { id: 'grass',    name: 'Grasland', cost: 1,   passable: true,  elev: 0.06 },
  { id: 'sand',     name: 'Sand',     cost: 1.5, passable: true,  elev: 0.02 },
  { id: 'forest',   name: 'Wald',     cost: 2,   passable: true,  elev: 0.10 },
  { id: 'hills',    name: 'Hügel',    cost: 2,   passable: true,  elev: 0.55 },
  { id: 'mountain', name: 'Gebirge',  cost: 6,   passable: false, elev: 2.6 },
  { id: 'water',    name: 'Wasser',   cost: 8,   passable: false, elev: -1.35 },
  { id: 'swamp',    name: 'Sumpf',    cost: 2.5, passable: true,  elev: -0.06 },
  { id: 'snow',     name: 'Schnee',   cost: 2.5, passable: true,  elev: 1.9 }
];

export const RESOURCE_COLORS = {
  GOLD: '#e8b23a', WOOD: '#8a6a42', ORE: '#7d838c',
  CRYSTAL: '#69d4e8', GEMS: '#c558d8', AETHER: '#8ee07f'
};

const EMBER_FACTIONS = new Set(['aschenpakt', 'drachenkult', 'graufurten', 'staubzeit']);

const PROC_DEFAULTS = {
  goldMines: 2, sawmills: 2, orePits: 2, crystalMines: 1, gemMines: 1, aetherMines: 1,
  piles: 8, chests: 5, artifacts: 3, guards: 9, guardPowerBase: 120, guardPowerScale: 90,
  banks: 2, shrines: 2, wheels: 2, aocForts: 2, ashas: 1
};

/** Stadt-Startpositionen wie GameEngine.townPositions() */
function townPositions(w, h, n) {
  switch (n) {
    case 2: return [[2, h >> 1], [w - 3, h >> 1]];
    case 3: return [[2, h >> 2], [w - 3, h >> 2], [w >> 1, h - 3]];
    default: return [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]];
  }
}

/** A* über Hexes; costFn(hexTerrainId) → Kosten (Infinity = blockiert) */
function findPath(w, h, terrain, costFn, sx, sy, tx, ty) {
  const size = w * h;
  const idx = (x, y) => y * w + x;
  const start = idx(sx, sy), goal = idx(tx, ty);
  const g = new Float64Array(size).fill(Infinity);
  const from = new Int32Array(size).fill(-1);
  const closed = new Uint8Array(size);
  // offene Liste als einfaches Array (Karten ≤ ~1200 Hexes)
  const open = [start];
  g[start] = 0;
  const hDist = (x, y) => hexDistance(x, y, tx, ty);
  while (open.length) {
    let bestI = 0, bestF = Infinity;
    for (let i = 0; i < open.length; i++) {
      const f = g[open[i]] + hDist(open[i] % w, (open[i] / w) | 0);
      if (f < bestF) { bestF = f; bestI = i; }
    }
    const cur = open.splice(bestI, 1)[0];
    if (cur === goal) break;
    closed[cur] = 1;
    const cx = cur % w, cy = (cur / w) | 0;
    for (const [nx, ny] of neighbors(cx, cy, w, h)) {
      const ni = idx(nx, ny);
      if (closed[ni]) continue;
      const c = costFn(terrain[ni], ni);
      if (!isFinite(c)) continue;
      const ng = g[cur] + c;
      if (ng < g[ni]) {
        g[ni] = ng; from[ni] = cur;
        if (!open.includes(ni)) open.push(ni);
      }
    }
  }
  if (g[goal] === Infinity) return null;
  const path = [];
  for (let c = goal; c !== -1; c = from[c]) path.push([c % w, (c / w) | 0]);
  return path.reverse();
}

/** Straßen-Kosten wie HexMath/CarveRoad im Original: Gras 1, Wald/Hügel 2, Wasser 6, sonst 3 */
const roadCost = (t) => {
  switch (t) {
    case T.GRASS: case T.SAND: case T.SNOW: case T.SWAMP: return 1.2;
    case T.FOREST: case T.HILLS: return 2.2;
    case T.WATER: return 3.2;  // Brücken sind erwünscht (Ozean bleibt teuer über Distanz)
    default: return 3.5; // Gebirge als Pass
  }
};

/**
 * Erzeugt eine Welt aus einem Szenario.
 * @param {object} scenario ScenarioDef aus content.json
 * @param {object} content kompletter Content (factions, creatures)
 * @param {number} [seedOverride] neuer Seed („Neue Welt“-Knopf)
 */
export function generateWorld(scenario, content, seedOverride) {
  const w = scenario.mapW, h = scenario.mapH;
  const baseSeed = (seedOverride ?? scenario.seed ?? 0) >>> 0;
  const seed = (baseSeed ^ hashString(scenario.id)) >>> 0;
  const rng = new Rng(seed);
  const nElev = new ValueNoise(seed ^ 0x9e3779b9);
  const nRidge = new ValueNoise(seed ^ 0x51ed270b);
  const nForest = new ValueNoise(seed ^ 0x2545f491);
  const nSwamp = new ValueNoise(seed ^ 0x8da6b343);
  const nMask = new ValueNoise(seed ^ 0x1b56c4e9);
  const nDetail = new ValueNoise(seed ^ 0x7f4a7c15); // für 3D-Terrain-Detail
  const nColor = new ValueNoise(seed ^ 0x3c6ef372);  // für Farb-Variation

  const terrain = new Uint8Array(w * h).fill(T.GRASS);

  // --- Terrain ---
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const cx = x + 0.5, cy = y + 0.5;

      // Seen/Meer: großflächiges Rauschen, an den Rändern stärker (Küsten)
      const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
      const edgeBoost = edge < 2 ? (2 - edge) * 0.07 : 0;
      const lake = nElev.fbm(cx * 0.11 + 13.7, cy * 0.11 + 41.2, 4) - edgeBoost;
      // zweites Seefeld (gröber) für Binnengewässer; Vereinigung = min
      const lake2 = nElev.fbm(cx * 0.07 + 91.2, cy * 0.07 + 7.7, 3) - 0.01;
      const lakeN = Math.min(lake, lake2);

      // Gebirgszüge: Ridged-Rauschen in regionalen Bändern
      const mask = nMask.fbm(cx * 0.06 + 5.1, cy * 0.06 + 9.4, 3);
      const ridge = nRidge.ridged(cx * 0.13 + 2.3, cy * 0.13 + 8.8, 4);
      const mount = ridge * (0.55 + mask * 0.75);
      const swampN = nSwamp.fbm(cx * 0.14 + 71.3, cy * 0.14 + 11.9, 3);

      if (lakeN < 0.355) {
        terrain[i] = T.WATER;
      } else if (lakeN < 0.39 && swampN > 0.64) {
        terrain[i] = T.SWAMP;            // Sumpf nur in Ufernähe
      } else if (mount > 0.69) {
        terrain[i] = T.MOUNTAIN;
      } else if (mount > 0.62) {
        terrain[i] = T.HILLS;
      } else if (nForest.fbm(cx * 0.15 + 31.4, cy * 0.15 + 17.6, 4) > 0.58) {
        terrain[i] = T.FOREST;
      } else {
        terrain[i] = T.GRASS;
      }
    }
  }

  // Schneegipfel auf höchsten Bergen + Strandring um Wasser
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (terrain[i] === T.MOUNTAIN) {
        const cx = x + 0.5, cy = y + 0.5;
        const ridge = nRidge.ridged(cx * 0.13 + 2.3, cy * 0.13 + 8.8, 4);
        const mask = nMask.fbm(cx * 0.06 + 5.1, cy * 0.06 + 9.4, 3);
        if (ridge * (0.55 + mask * 0.75) > 0.78) terrain[i] = T.SNOW;
      } else if (terrain[i] !== T.WATER && terrain[i] !== T.SWAMP) {
        for (const [nx, ny] of neighbors(x, y, w, h)) {
          if (terrain[ny * w + nx] === T.WATER) { terrain[i] = T.SAND; break; }
        }
      }
    }
  }

  // --- Städte (wie townPositions + clearArea) ---
  const players = scenario.players;
  const towns = [];
  const positions = townPositions(w, h, players.length);
  players.forEach((p, i) => {
    const [tx, ty] = positions[i];
    // Umkreis Radius 2 freiräumen
    for (let y = ty - 2; y <= ty + 2; y++) {
      for (let x = tx - 2; x <= tx + 2; x++) {
        if (x < 0 || x >= w || y < 0 || y >= h) continue;
        if (hexDistance(x, y, tx, ty) <= 2) terrain[y * w + x] = T.GRASS;
      }
    }
    const faction = content.factions.find((f) => f.id === p.factionId);
    towns.push({
      id: `town_${i}`,
      name: p.townName || (faction ? faction.name + 'stadt' : 'Stadt'),
      factionId: p.factionId,
      color: p.color,
      playerIndex: i,
      isHuman: !!p.isHuman,
      x: tx, y: ty
    });
  });

  // --- Objekte (placeMirrored für Fairness wie im Original) ---
  const proc = { ...PROC_DEFAULTS, ...(scenario.proc || {}) };
  const occupied = new Set();
  for (const t of towns) {
    occupied.add(t.y * w + t.x);
    for (const [nx, ny] of neighbors(t.x, t.y, w, h)) occupied.add(ny * w + nx);
  }

  const creaturesByCost = content.creatures
    .map((c) => ({ ...c, power: c.attack + c.defense + c.hp / 8 }))
    .sort((a, b) => a.power - b.power);

  function guardStack(budget) {
    const usable = creaturesByCost.filter((c) => c.power * 2 <= budget);
    if (!usable.length) return [{ name: 'Wächter', count: Math.max(1, Math.round(budget / 90)) }];
    const pick = usable[Math.min(usable.length - 1, 1 + Math.floor(rng.next() * Math.min(usable.length, 10)))];
    const count = Math.max(1, Math.round(budget / Math.max(8, pick.power)));
    return [{ name: pick.name, count }];
  }

  /** freies Hex suchen (passabel, Abstand zu Städten, optional Gelände-Präferenz) */
  function findSpot(preferNear, minTownDist = 3) {
    for (let attempt = 0; attempt < 220; attempt++) {
      const x = rng.int(1, w - 2), y = rng.int(1, h - 2);
      const i = y * w + x;
      if (occupied.has(i)) continue;
      const t = terrain[i];
      if (t === T.WATER || t === T.MOUNTAIN) continue;
      let ok = true;
      for (const town of towns) {
        if (hexDistance(x, y, town.x, town.y) < minTownDist) { ok = false; break; }
      }
      if (!ok) continue;
      if (preferNear) {
        let near = false;
        for (const [nx, ny] of neighbors(x, y, w, h)) {
          if (terrain[ny * w + nx] === preferNear) { near = true; break; }
        }
        if (!near && attempt < 150) continue; // zuerst Umgebungs-Hexes bevorzugen
      }
      return [x, y];
    }
    return null;
  }

  const objects = [];
  function placeMirrored(type, props, preferNear, minTownDist = 3) {
    const spot = findSpot(preferNear, minTownDist);
    if (!spot) return;
    const [x, y] = spot;
    for (const [px, py] of [[x, y], [w - 1 - x, y]]) {
      const i = py * w + px;
      if (px < 1 || px > w - 2 || occupied.has(i)) continue;
      const t = terrain[i];
      if (t === T.WATER || t === T.MOUNTAIN) continue;
      occupied.add(i);
      objects.push({ type, x: px, y: py, ...props });
    }
  }

  const pileResource = () => rng.pick(['GOLD', 'GOLD', 'WOOD', 'ORE', 'CRYSTAL', 'GEMS']);
  const pileAmount = (r) => (r === 'GOLD' ? rng.int(600, 1000) : rng.int(3, 6));

  for (let i = 0; i < proc.goldMines; i++) placeMirrored('MINE', { resource: 'GOLD', amount: 1000 }, T.MOUNTAIN);
  for (let i = 0; i < proc.sawmills; i++) placeMirrored('MINE', { resource: 'WOOD', amount: 2 }, T.FOREST);
  for (let i = 0; i < proc.orePits; i++) placeMirrored('MINE', { resource: 'ORE', amount: 2 }, T.MOUNTAIN);
  for (let i = 0; i < proc.crystalMines; i++) placeMirrored('MINE', { resource: 'CRYSTAL', amount: 1 }, T.MOUNTAIN);
  for (let i = 0; i < proc.gemMines; i++) placeMirrored('MINE', { resource: 'GEMS', amount: 1 }, T.MOUNTAIN);
  for (let i = 0; i < proc.aetherMines; i++) placeMirrored('MINE', { resource: 'AETHER', amount: 1 }, T.MOUNTAIN);
  for (let i = 0; i < proc.piles; i++) placeMirrored('PILE', { resource: pileResource(), amount: 0 }, null, 2);
  for (let i = 0; i < proc.chests; i++) placeMirrored('CHEST', { resource: 'GOLD', amount: rng.int(500, 1000) }, null, 2);
  for (let i = 0; i < proc.artifacts; i++) placeMirrored('ARTIFACT', { artifactId: 'artefakt' }, null, 2);
  for (let i = 0; i < proc.guards; i++) {
    const spot = findSpot(null, 2);
    if (!spot) continue;
    const [x, y] = spot;
    const dist0 = hexDistance(x, y, towns[0].x, towns[0].y);
    const budget = proc.guardPowerBase + dist0 * proc.guardPowerScale;
    occupied.add(y * w + x);
    objects.push({ type: 'GUARD', x, y, guards: guardStack(budget), guardPower: budget });
  }
  for (let i = 0; i < proc.banks; i++) placeMirrored('BANK', { resource: 'GOLD', amount: rng.int(1200, 2200) }, null, 3);
  for (let i = 0; i < proc.shrines; i++) placeMirrored('SHRINE', {}, null, 2);
  for (let i = 0; i < proc.wheels; i++) placeMirrored('WHEEL', { resource: rng.pick(['WOOD', 'ORE', 'CRYSTAL', 'GEMS']), amount: rng.int(2, 4) }, null, 2);
  for (let i = 0; i < proc.aocForts; i++) placeMirrored('FORT', { guards: guardStack(rng.int(220, 580)) }, T.HILLS, 3);
  for (let i = 0; i < proc.ashas; i++) {
    // Träne der Ascha: weit weg von Städten (≥ 7 Hex)
    const spot = findSpot(null, 7);
    if (!spot) continue;
    occupied.add(spot[1] * w + spot[0]);
    objects.push({ type: 'TEAR', x: spot[0], y: spot[1], resource: 'GOLD', amount: 5000, guards: guardStack(500) });
  }

  // --- Straßen (carveRoad: Stadt↔Stadt + Stadt→Minen/Bank/Fort/Träne) ---
  const roads = new Uint8Array(w * h);
  function carve(from, to) {
    const path = findPath(w, h, terrain, roadCost, from.x, from.y, to.x, to.y);
    if (!path) return;
    for (const [x, y] of path) roads[y * w + x] = 1;
  }
  for (let i = 1; i < towns.length; i++) carve(towns[0], towns[i]);
  const roadTargets = objects.filter((o) => ['MINE', 'BANK', 'FORT', 'TEAR', 'WHEEL'].includes(o.type));
  for (const o of roadTargets) {
    // von der nächstgelegenen Stadt
    let best = towns[0], bd = Infinity;
    for (const t of towns) {
      const d = hexDistance(t.x, t.y, o.x, o.y);
      if (d < bd) { bd = d; best = t; }
    }
    if (bd <= 18) carve(best, o);
  }

  // Brücken = Straßen-Hexes auf Wasser
  const bridges = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (roads[y * w + x] && terrain[y * w + x] === T.WATER) bridges.push({ x, y });
    }
  }

  // --- Glut-Zonen (Ember-Partikel): Aschen-Fraktionen + Tränen ---
  const emberZones = [];
  for (const t of towns) {
    if (EMBER_FACTIONS.has(t.factionId)) emberZones.push({ x: t.x, y: t.y, r: 5, strength: 1 });
  }
  for (const o of objects) {
    if (o.type === 'TEAR') emberZones.push({ x: o.x, y: o.y, r: 6, strength: 0.8 });
  }
  if (!emberZones.length && towns.length) {
    emberZones.push({ x: towns[0].x, y: towns[0].y, r: 4, strength: 0.5 });
  }

  return {
    w, h, seed,
    scenario,
    terrain, roads, bridges,
    towns, objects, emberZones,
    noise: { detail: nDetail, color: nColor },
    rng
  };
}
