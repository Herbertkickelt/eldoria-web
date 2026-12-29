// Strukturen: Städte, Burgen, Minen (6 Typen), Brücken, Wälder, Objekte.
// Alles prozedural aus Three.js-Primitiven – keine externen Modelle.
//
// Performance: Jede Struktur wird nach dem Bau pro Material zu EINEM Mesh
// verschmolzen (bakeGroup) – aus ~90 Einzel-Meshes pro Stadt werden ~6
// Draw-Calls. Animierte Teile (Fahnen, Edelsteine, Räder, Fackeln) bleiben
// separat und werden über userData.anims animiert.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RESOURCE_COLORS } from '../core/mapgen.js';

// Fraktionsfarben für Banner
const FACTION_COLORS = {
  sonnenbund: '#f2c230', aschenpakt: '#d3452b', wellenreich: '#2d8bb3', himmelsschmiede: '#b07a3c',
  drachenkult: '#e0662a', pilzwald: '#9a5ad9', schattenkrone: '#5a4a7a', graufurten: '#8a8f95',
  arkanturn: '#3f6fd6', staubzeit: '#c6b08a', mondbastion: '#b9c7d6', erdharz: '#7a5a3a',
  mistfall: '#6e8f9a', thornwatch: '#4f8a4a'
};

function std(color, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...opts });
  m.userData.shared = true;
  return m;
}

// Geteilte Materialien (werden nie disposed)
const M = {
  stone: std('#8d8a80'),
  stoneDark: std('#5a5751', { roughness: 0.95 }),
  wood: std('#6b4b2a'),
  woodDark: std('#4a3019', { roughness: 0.9 }),
  roofRed: std('#8a2f2f', { roughness: 0.7 }),
  roofTeal: std('#2d6b6a', { roughness: 0.7 }),
  roofSlate: std('#4f5560', { roughness: 0.8 }),
  plaster: std('#c9b99a'),
  plasterWarm: std('#d9c3a0'),
  gold: std('#e8b23a', { roughness: 0.35, metalness: 0.6 }),
  window: std('#ffe9a6', { emissive: '#ffb347', emissiveIntensity: 1.1, roughness: 0.4 }),
  leaf: std('#2f4a2a', { roughness: 0.95, flatShading: true }),
  leafLight: std('#3f6235', { roughness: 0.95, flatShading: true }),
  trunk: std('#4a3220', { roughness: 0.95 }),
  rock: std('#6e7076', { roughness: 0.95, flatShading: true }),
  iron: std('#3b3f45', { roughness: 0.5, metalness: 0.7 }),
  market: std('#a89878', { roughness: 1 }),
  water: std('#2d6b7a', { roughness: 0.2, metalness: 0.1 })
};

const resMatCache = new Map();
function resMat(resource) {
  const rc = RESOURCE_COLORS[resource] || '#999';
  if (!resMatCache.has(resource)) {
    resMatCache.set(resource, std(rc, { roughness: 0.4, metalness: 0.3, emissive: rc, emissiveIntensity: 0.15 }));
  }
  return resMatCache.get(resource);
}
const clothCache = new Map();
function clothMat(color) {
  if (!clothCache.has(color)) clothCache.set(color, std(color, { side: THREE.DoubleSide, roughness: 0.8 }));
  return clothCache.get(color);
}

// --- Primitiven-Helfer ---
function box(w, h, d, material, x, y, z, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z); m.rotation.y = ry;
  m.castShadow = m.receiveShadow = true;
  return m;
}
function cyl(rt, rb, h, seg, material, x, y, z) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}
function cone(r, h, seg, material, x, y, z) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}
/** dreieckiges Prisma als Satteldach (First entlang Z) */
function gableRoof(width, depth, material, x, y, z) {
  const r = width / 1.732;
  const geo = new THREE.CylinderGeometry(r, r, depth, 3, 1);
  geo.rotateX(-Math.PI / 2);           // Achse → Z, eine Spitze nach oben
  geo.translate(0, r * 0.5, 0);        // Grundkante auf y=0
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Fahne an Mast; Tuch ist segmentiert und animiert */
function flag(color, x, y, z, h = 3) {
  const g = new THREE.Group();
  g.add(cyl(0.04, 0.05, h, 6, M.woodDark, 0, h / 2, 0));
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), M.gold);
  knob.position.y = h + 0.05;
  g.add(knob);
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.6, 7, 2), clothMat(color));
  cloth.position.set(0.56, h - 0.35, 0);
  cloth.castShadow = true;
  cloth.userData.animated = { type: 'flag', phase: Math.random() * 6 };
  g.add(cloth);
  g.position.set(x, y, z);
  return g;
}

function animated(obj, anim) {
  obj.userData.animated = { phase: Math.random() * 6.283, ...anim };
  return obj;
}

/** Turm mit Zinnen oder Kegeldach */
function tower(r, h, material, x, y, z, roofMat = null) {
  const g = new THREE.Group();
  g.add(cyl(r, r * 1.08, h, 10, material, 0, h / 2, 0));
  if (!roofMat) {
    g.add(cyl(r * 1.18, r * 1.18, 0.25, 10, M.stoneDark, 0, h + 0.12, 0));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      g.add(box(0.22, 0.3, 0.22, M.stoneDark, Math.cos(a) * r * 1.05, h + 0.4, Math.sin(a) * r * 1.05));
    }
  } else {
    g.add(cyl(r * 1.2, r * 1.2, 0.2, 10, M.stoneDark, 0, h + 0.1, 0));
    g.add(cone(r * 1.25, r * 1.8, 10, roofMat, 0, h + r * 0.9 + 0.1, 0));
  }
  g.add(box(0.16, 0.26, 0.05, M.window, 0, h * 0.6, r + 0.01));
  g.position.set(x, y, z);
  return g;
}

/** Haus mit Satteldach + Giebel */
function house(w, d, h, roofMat, wallMat, x, y, z, ry = 0) {
  const g = new THREE.Group();
  g.add(box(w, h, d, wallMat, 0, h / 2, 0));
  // Giebelwand (Dreieck als Prisma)
  const gr = w / 1.732;
  const gable = new THREE.Mesh(new THREE.CylinderGeometry(gr, gr, d * 0.98, 3, 1), wallMat);
  gable.geometry.rotateX(-Math.PI / 2);
  gable.geometry.translate(0, gr * 0.5, 0);
  gable.position.y = h;
  gable.castShadow = true;
  g.add(gable);
  g.add(gableRoof(w + 0.14, d + 0.18, roofMat, 0, h - 0.02, 0));
  g.add(box(0.14, 0.2, 0.04, M.window, w * 0.25, h * 0.55, d / 2 + 0.02));
  g.add(box(0.14, 0.2, 0.04, M.window, -w * 0.25, h * 0.55, d / 2 + 0.02));
  g.add(box(0.16, 0.3, 0.04, M.woodDark, 0, 0.15, d / 2 + 0.02));
  g.position.set(x, y, z);
  g.rotation.y = ry;
  return g;
}

// ------------------------------------------------------------
// Stadt: Plateau, Mauerring, Tor, Bergfried, Häuser, Brunnen, Fahnen
// ------------------------------------------------------------
export function buildTown(town) {
  const g = new THREE.Group();
  g.name = `town_${town.id}`;
  const color = FACTION_COLORS[town.factionId] || '#cccccc';
  const R = 2.4;

  g.add(cyl(R + 0.9, R + 1.3, 0.5, 16, M.stoneDark, 0, 0.25, 0));
  g.add(cyl(R - 0.1, R - 0.1, 0.52, 16, M.market, 0, 0.26, 0));   // Platz
  const segs = 10;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    if (i === 0 || i === 1) continue;
    g.add(box(1.55, 1.3, 0.35, M.stone, Math.cos(a) * R, 1.15, Math.sin(a) * R, Math.PI / 2 - a));
    g.add(box(1.5, 0.18, 0.45, M.stoneDark, Math.cos(a) * R, 1.88, Math.sin(a) * R, Math.PI / 2 - a));
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    g.add(tower(0.42, 2.3, M.stone, Math.cos(a) * R, 0.5, Math.sin(a) * R));
  }
  // Torbau
  const ga = Math.PI * 0.1;
  g.add(box(1.3, 1.7, 0.5, M.stoneDark, Math.cos(ga) * R, 1.35, Math.sin(ga) * R, Math.PI / 2 - ga));
  g.add(box(0.6, 1.1, 0.52, M.woodDark, Math.cos(ga) * R, 1.05, Math.sin(ga) * R, Math.PI / 2 - ga));
  g.add(box(1.4, 0.3, 0.6, M.stone, Math.cos(ga) * R, 2.35, Math.sin(ga) * R, Math.PI / 2 - ga));
  g.add(tower(0.3, 2.6, M.stone, Math.cos(ga + 0.3) * R, 0.5, Math.sin(ga + 0.3) * R, M.roofRed));
  // Bergfried
  g.add(cyl(0.9, 1.15, 3.6, 8, M.stone, 0, 2.3, 0));
  g.add(cyl(1.15, 1.15, 0.3, 8, M.stoneDark, 0, 4.25, 0));
  g.add(cone(1.1, 1.7, 8, M.roofRed, 0, 5.25, 0));
  g.add(box(0.3, 0.5, 0.3, M.window, 0, 3.4, 0.95));
  g.add(box(0.3, 0.5, 0.3, M.window, 0.95, 3.4, 0));
  // Häuser im Ring (zwei Reihen versetzt)
  const nH = 7;
  for (let i = 0; i < nH; i++) {
    const a = (i / nH) * Math.PI * 2 + 0.45;
    const r = 1.6;
    const roof = [M.roofRed, M.roofTeal, M.roofSlate][i % 3];
    g.add(house(0.62, 0.55, 0.55 + (i % 2) * 0.15, roof, i % 2 ? M.plaster : M.plasterWarm,
      Math.cos(a) * r, 0.52, Math.sin(a) * r, -a + Math.PI / 2));
  }
  // Brunnen
  g.add(cyl(0.3, 0.34, 0.3, 8, M.stoneDark, 1.1, 0.65, -0.9));
  g.add(cyl(0.22, 0.22, 0.1, 8, M.water, 1.1, 0.82, -0.9));
  // Fahnen
  g.add(flag(color, 1.75, 0.5, -1.75, 2.8));
  g.add(flag(town.colorHex || '#ffffff', -1.75, 0.5, 1.75, 2.4));

  bakeGroup(g);
  g.userData.label = town.name;
  return g;
}

// ------------------------------------------------------------
// Mine: Stolleneingang, Fördergerüst, Lore, Erzhaufen, Fackel
// ------------------------------------------------------------
const MINE_NAMES = {
  GOLD: 'Goldmine', WOOD: 'Sägewerk', ORE: 'Erzschacht', CRYSTAL: 'Kristallhöhle', GEMS: 'Edelsteinkluft', AETHER: 'Ätherquelle'
};

export function buildMine(obj, rng) {
  const g = new THREE.Group();
  g.name = `mine_${obj.resource}`;
  const res = resMat(obj.resource);

  if (obj.resource === 'WOOD') {
    // Sägewerk: Hütte, Holzstapel, Sägeblatt
    g.add(house(1.1, 0.9, 0.8, M.roofSlate, M.wood, 0, 0.05, -0.3, 0.2));
    for (let i = 0; i < 5; i++) {
      const log = cyl(0.11, 0.11, 0.9, 6, M.wood, -0.7 + (i % 3) * 0.24, 0.11 + Math.floor(i / 3) * 0.2, 0.75);
      log.rotation.z = Math.PI / 2; log.rotation.y = 0.1;
      g.add(log);
    }
    const blade = animated(cyl(0.42, 0.42, 0.03, 12, M.iron, 0.5, 0.75, 0.45), { type: 'spin', speed: 6 });
    blade.rotation.x = Math.PI / 2;
    g.add(blade);
    g.add(box(0.08, 0.7, 0.08, M.woodDark, 0.5, 0.4, 0.45));
  } else if (obj.resource === 'CRYSTAL' || obj.resource === 'GEMS' || obj.resource === 'AETHER') {
    // Kristallhöhle: Fels mit leuchtenden Kristallen
    g.add(cyl(1.3, 1.8, 1.0, 7, M.rock, 0, 0.5, 0));
    g.add(box(0.8, 0.8, 0.5, M.stoneDark, 0, 0.4, 1.3));
    for (let i = 0; i < 7; i++) {
      const s = rng.range(0.18, 0.42);
      const c = animated(new THREE.Mesh(new THREE.OctahedronGeometry(s, 0), res), { type: 'bob', baseY: 0.8 + s, spin: 0.6, amp: 0.04 });
      const a = rng.range(-1.2, 1.2), r = rng.range(0.5, 1.3);
      c.position.set(Math.sin(a) * r, 0.8 + s, Math.cos(a) * r + 0.2);
      c.scale.y = 1.8;
      c.castShadow = true;
      g.add(c);
    }
  } else {
    // Gold/Erz: Hügel mit Stollen, Gerüst, Lore, Haufen
    g.add(cyl(1.5, 2.0, 1.1, 8, M.rock, 0, 0.55, 0));
    g.add(box(0.9, 0.9, 0.5, M.stoneDark, 0, 0.45, 1.55));
    g.add(box(0.6, 0.65, 0.1, M.woodDark, 0, 0.33, 1.8));
    g.add(box(0.12, 1.8, 0.12, M.woodDark, -0.45, 1.95, 0.5));
    g.add(box(0.12, 1.8, 0.12, M.woodDark, 0.45, 1.95, 0.5));
    g.add(box(1.1, 0.12, 0.12, M.woodDark, 0, 2.8, 0.5));
    const pulley = cyl(0.18, 0.18, 1.0, 8, M.wood, 0, 2.65, 0.5);
    pulley.rotation.x = Math.PI / 2;
    g.add(pulley);
    g.add(box(0.05, 0.05, 1.6, M.iron, -0.18, 1.12, 1.2));
    g.add(box(0.05, 0.05, 1.6, M.iron, 0.18, 1.12, 1.2));
    g.add(box(0.5, 0.3, 0.7, M.iron, 0, 1.3, 1.3));
    g.add(box(0.4, 0.18, 0.55, res, 0, 1.52, 1.3));
    for (let i = 0; i < 4; i++) {
      const s = rng.range(0.18, 0.34);
      const o = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), res);
      o.position.set(rng.range(-1.1, 1.1), 1.1 + s * 0.5, rng.range(0.6, 1.5));
      o.castShadow = true;
      g.add(o);
    }
  }
  // Fackel am Eingang (eigenes Material → Flackern)
  const torchMat = new THREE.MeshBasicMaterial({ color: '#ffb347' });
  const torch = animated(new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 6), torchMat), { type: 'flicker', baseY: 1.3, amp: 0.12 });
  torch.position.set(0.72, 1.3, 1.75);
  g.add(torch);
  g.add(cyl(0.03, 0.03, 0.4, 5, M.woodDark, 0.72, 1.1, 1.75));

  bakeGroup(g);
  g.userData.label = MINE_NAMES[obj.resource] || 'Mine';
  return g;
}

// ------------------------------------------------------------
// Fort/Burg: kompakte Burg mit Türmen, Palisade, Banner
// ------------------------------------------------------------
export function buildFort() {
  const g = new THREE.Group();
  g.name = 'fort';
  g.add(cyl(1.9, 2.2, 0.6, 10, M.stoneDark, 0, 0.3, 0));
  g.add(box(1.6, 1.4, 1.6, M.stone, 0, 1.3, 0));
  g.add(gableRoof(1.8, 1.8, M.roofSlate, 0, 2.0, 0));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    g.add(tower(0.32, 2.0, M.stone, Math.cos(a) * 0.9, 0.6, Math.sin(a) * 0.9, M.roofRed));
  }
  g.add(box(0.5, 0.8, 0.1, M.woodDark, 0, 1.0, 0.82));
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    if (i === 3 || i === 4) continue;
    const p = cyl(0.07, 0.09, 0.9, 5, M.woodDark, Math.cos(a) * 1.7, 1.0, Math.sin(a) * 1.7);
    p.rotation.z = (i % 2 ? 1 : -1) * 0.04;
    g.add(p);
  }
  g.add(flag('#9a3a3a', 0, 3.1, 0, 1.4));
  bakeGroup(g);
  g.userData.label = 'Wächterburg';
  return g;
}

// ------------------------------------------------------------
// Brücke: Steinbogen mit Geländer
// ------------------------------------------------------------
export function buildBridge(length) {
  const g = new THREE.Group();
  g.name = 'bridge';
  const L = length;
  g.add(box(0.9, 0.16, L, M.stone, 0, 0.0, 0));
  const arc = new THREE.Mesh(new THREE.TorusGeometry(L * 0.42, 0.16, 6, 14, Math.PI), M.stoneDark);
  arc.rotation.y = Math.PI / 2;
  arc.position.y = -L * 0.42 + 0.02;
  arc.castShadow = true;
  g.add(arc);
  for (const zz of [-L * 0.42, L * 0.42]) g.add(cyl(0.2, 0.26, 0.8, 8, M.stoneDark, 0, -0.4, zz));
  for (const sx of [-0.42, 0.42]) {
    g.add(box(0.08, 0.08, L, M.stone, sx, 0.42, 0));
    for (let i = 0; i <= 4; i++) g.add(box(0.08, 0.3, 0.08, M.stone, sx, 0.25, -L / 2 + (i / 4) * L));
  }
  bakeGroup(g);
  return g;
}

// ------------------------------------------------------------
// Objekte
// ------------------------------------------------------------
const RESOURCE_NAMES = { GOLD: 'Goldhaufen', WOOD: 'Holzstapel', ORE: 'Erzhaufen', CRYSTAL: 'Kristalle', GEMS: 'Edelsteine', AETHER: 'Äther' };

export function buildObject(obj, rng) {
  const g = new THREE.Group();
  g.name = `obj_${obj.type}`;
  switch (obj.type) {
    case 'CHEST': {
      g.add(box(0.6, 0.4, 0.4, M.wood, 0, 0.2, 0));
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.6, 8, 1, false, 0, Math.PI), M.woodDark);
      lid.rotation.z = Math.PI / 2;
      lid.position.y = 0.4;
      lid.castShadow = true;
      g.add(lid);
      g.add(box(0.64, 0.08, 0.44, M.gold, 0, 0.26, 0));
      g.add(box(0.1, 0.12, 0.05, M.gold, 0, 0.36, 0.21));
      g.userData.label = 'Truhe';
      break;
    }
    case 'PILE': {
      const res = resMat(obj.resource);
      for (let i = 0; i < 6; i++) {
        const s = rng.range(0.16, 0.3);
        let o;
        if (obj.resource === 'WOOD') {
          o = cyl(s, s, s * 2.4, 6, M.wood, 0, 0, 0);
          o.rotation.set(Math.PI / 2, 0, rng.range(-0.4, 0.4));
        } else {
          o = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), res);
        }
        o.position.set(rng.range(-0.35, 0.35), s * 0.8 + (i > 3 ? 0.3 : 0), rng.range(-0.35, 0.35));
        if (obj.resource !== 'WOOD') o.rotation.set(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
        o.castShadow = true;
        g.add(o);
      }
      g.userData.label = RESOURCE_NAMES[obj.resource] || 'Rohstoffhaufen';
      break;
    }
    case 'ARTIFACT': {
      g.add(cyl(0.45, 0.55, 0.3, 8, M.stoneDark, 0, 0.15, 0));
      g.add(cyl(0.3, 0.4, 0.4, 8, M.stone, 0, 0.5, 0));
      const gem = animated(new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0),
        std('#8ee0ff', { emissive: '#4fb8ff', emissiveIntensity: 1.4, roughness: 0.2, metalness: 0.4 })),
        { type: 'bob', baseY: 1.2, spin: 1.2, amp: 0.1 });
      gem.position.y = 1.2;
      g.add(gem);
      g.userData.label = 'Artefakt';
      break;
    }
    case 'SHRINE': {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        g.add(cyl(0.12, 0.14, 1.2, 6, M.stone, Math.cos(a) * 0.7, 0.6, Math.sin(a) * 0.7));
      }
      g.add(cyl(0.8, 0.8, 0.15, 8, M.stone, 0, 1.25, 0));
      const orb = animated(new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10),
        std('#c9a0ff', { emissive: '#9a5cff', emissiveIntensity: 1.8, roughness: 0.2 })),
        { type: 'bob', baseY: 1.7, spin: 0.5, amp: 0.08 });
      orb.position.y = 1.7;
      g.add(orb);
      g.userData.label = 'Lernschrein';
      break;
    }
    case 'WHEEL': {
      g.add(cyl(0.9, 1.1, 1.4, 8, M.wood, 0, 0.7, 0));
      g.add(cone(1.15, 0.9, 8, M.roofRed, 0, 1.85, 0));
      const wheel = new THREE.Group();
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.05, 6, 14), M.woodDark);
      rim.castShadow = true;
      wheel.add(rim);
      for (let i = 0; i < 4; i++) {
        const spoke = box(0.06, 1.1, 0.06, M.wood, 0, 0, 0);
        spoke.rotation.z = (i / 4) * Math.PI;
        wheel.add(spoke);
      }
      wheel.position.set(0, 1.1, 0.76);
      animated(wheel, { type: 'spin', speed: 1.6 });
      g.add(wheel);
      g.add(box(0.08, 0.5, 0.3, M.woodDark, 0, 0.9, 0.6));
      g.userData.label = 'Windmühle';
      break;
    }
    case 'BANK': {
      g.add(cyl(1.0, 1.2, 0.25, 10, M.stoneDark, 0, 0.12, 0));
      g.add(box(1.2, 1.0, 1.0, M.stone, 0, 0.75, 0));
      g.add(box(1.5, 0.22, 1.3, M.stoneDark, 0, 1.36, 0));
      for (let i = 0; i < 4; i++) g.add(cyl(0.08, 0.08, 1.0, 6, M.plaster, -0.45 + i * 0.3, 0.75, 0.52));
      g.add(box(1.0, 0.3, 0.8, M.gold, 0, 0.5, 0.1));
      g.add(flag('#d9b13b', 0.6, 1.45, -0.4, 1.3));
      g.userData.label = 'Bank';
      break;
    }
    case 'TEAR': {
      g.add(cyl(1.4, 1.8, 0.4, 8, M.stoneDark, 0, 0.2, 0));
      g.add(cyl(0.9, 1.2, 0.5, 8, M.stone, 0, 0.65, 0));
      const tear = animated(new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.3, 6),
        std('#ffb347', { emissive: '#ff7a1a', emissiveIntensity: 2.2, roughness: 0.3 })),
        { type: 'bob', baseY: 1.7, spin: 0.9, amp: 0.12 });
      tear.position.y = 1.7;
      g.add(tear);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        g.add(cyl(0.08, 0.1, 1.0, 5, M.stoneDark, Math.cos(a) * 1.1, 0.9, Math.sin(a) * 1.1));
      }
      g.userData.label = 'Träne der Ascha';
      break;
    }
    case 'GUARD': {
      const tent = new THREE.Mesh(new THREE.ConeGeometry(0.8, 1.0, 4), clothMat('#7a3a3a'));
      tent.position.y = 0.5; tent.rotation.y = Math.PI / 4;
      tent.castShadow = true;
      g.add(tent);
      g.add(box(0.6, 0.5, 0.5, M.woodDark, 0.9, 0.25, -0.6));
      g.add(flag('#9a3a3a', -0.9, 0, 0.6, 1.8));
      g.userData.label = 'Wächter';
      break;
    }
    default:
      g.add(box(0.4, 0.4, 0.4, M.stone, 0, 0.2, 0));
  }
  bakeGroup(g);
  return g;
}

// ------------------------------------------------------------
// Wald & Felsen (instanziert)
// ------------------------------------------------------------
export function buildForest(spots, rng, quality) {
  const perHex = quality === 'high' ? 6 : 3;
  const trees = [];
  for (const s of spots) {
    const n = perHex + (rng.chance(0.5) ? 2 : 0);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.next()) * 0.64;
      trees.push({ x: s.x + Math.cos(a) * r, z: s.z + Math.sin(a) * r, s: rng.range(0.7, 1.35), dark: rng.chance(0.45) });
    }
  }
  const group = new THREE.Group();
  group.name = 'forest';
  if (!trees.length) return { group, count: 0, dispose() {} };

  const trunkGeo = new THREE.CylinderGeometry(0.06, 0.09, 0.6, 5);
  trunkGeo.translate(0, 0.3, 0);
  const crownGeo = new THREE.ConeGeometry(0.42, 1.3, 6);
  crownGeo.translate(0, 1.15, 0);
  const crown2Geo = new THREE.ConeGeometry(0.3, 0.9, 6);
  crown2Geo.translate(0, 1.85, 0);

  const dark = trees.filter((t) => t.dark), light = trees.filter((t) => !t.dark);
  const mk = (geo, mat, list, yOffset = 0) => {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    list.forEach((t, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(0, Math.PI * 2));
      sc.set(t.s, t.s * rng.range(0.9, 1.25), t.s);
      v.set(t.x, t.y + yOffset, t.z);
      m.compose(v, q, sc);
      im.setMatrixAt(i, m);
    });
    im.castShadow = true; im.receiveShadow = true;
    group.add(im);
    return im;
  };
  const trunks = mk(trunkGeo, M.trunk, trees);
  const crownsD = mk(crownGeo, M.leaf, dark);
  const crowns2D = mk(crown2Geo, M.leaf, dark);
  const crownsL = mk(crownGeo, M.leafLight, light);
  const crowns2L = mk(crown2Geo, M.leafLight, light);
  return {
    group, count: trees.length,
    dispose() { trunkGeo.dispose(); crownGeo.dispose(); crown2Geo.dispose(); trunks.dispose(); crownsD.dispose(); crowns2D.dispose(); crownsL.dispose(); crowns2L.dispose(); }
  };
}

export function buildRocks(spots, rng) {
  const group = new THREE.Group();
  group.name = 'rocks';
  if (!spots.length) return { group, dispose() {} };
  const geo = new THREE.DodecahedronGeometry(0.35, 0);
  const mesh = new THREE.InstancedMesh(geo, M.rock, spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), e = new THREE.Euler();
  spots.forEach((s, i) => {
    q.setFromEuler(e.set(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3)));
    const k = rng.range(0.6, 1.8);
    sc.set(k, k * rng.range(0.6, 1.1), k);
    v.set(s.x, s.y + 0.1, s.z);
    m.compose(v, q, sc);
    mesh.setMatrixAt(i, m);
  });
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  return { group, dispose() { geo.dispose(); mesh.dispose(); } };
}

// ------------------------------------------------------------
// Geometrie-Verschmelzung: alle statischen Meshes einer Gruppe pro
// Material zu einem Mesh zusammenfassen. Animierte Knoten bleiben.
// ------------------------------------------------------------
export function bakeGroup(root) {
  root.updateMatrixWorld(true);
  const animRoots = [];
  const meshes = [];
  root.traverse((o) => {
    if (o.userData.animated) {
      // nur obersten animierten Knoten übernehmen
      let p = o.parent, nested = false;
      while (p && p !== root) { if (p.userData.animated) { nested = true; break; } p = p.parent; }
      if (!nested) animRoots.push(o);
      return;
    }
    if (o.isMesh) meshes.push(o);
  });
  const animSet = new Set();
  for (const a of animRoots) a.traverse((o) => animSet.add(o));

  const byMat = new Map();
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  for (const m of meshes) {
    if (animSet.has(m)) continue;
    const geo = m.geometry.clone();
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    // Polyeder (Dodekaeder/Octaeder) sind nicht indiziert – einheitlich machen
    if (!geo.index) {
      const n = geo.attributes.position.count;
      geo.setIndex(Array.from({ length: n }, (_, k) => k));
    }
    if (!byMat.has(m.material)) byMat.set(m.material, []);
    byMat.get(m.material).push(geo);
  }
  // alles Entfernen, dann animierte Knoten (lokale Transform auf root-Ebene) + Merge-Meshes neu einhängen
  for (const c of [...root.children]) root.remove(c);
  for (const a of animRoots) {
    new THREE.Matrix4().multiplyMatrices(inv, a.matrixWorld).decompose(a.position, a.quaternion, a.scale);
    root.add(a);
  }
  for (const [mat, geos] of byMat) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (geos.length > 1) for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  }
  root.userData.anims = animRoots;
  return root;
}

/** Animiert alle animierten Knoten einer Liste von Gruppen */
export function animateGroups(groups, time, dt) {
  for (const g of groups) {
    const anims = g.userData.anims;
    if (!anims) continue;
    for (const o of anims) {
      const a = o.userData.animated;
      switch (a.type) {
        case 'flag': {
          const pos = o.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            pos.setZ(i, Math.sin(time * 5 + x * 5 + a.phase) * 0.09 * (x + 0.55) + Math.sin(time * 2.3 + a.phase) * 0.03 * (x + 0.55));
          }
          pos.needsUpdate = true;
          break;
        }
        case 'bob':
          o.position.y = a.baseY + Math.sin(time * a.spin + a.phase) * a.amp;
          o.rotation.y += dt * a.spin;
          break;
        case 'spin':
          o.rotation.z += dt * a.speed;
          break;
        case 'flicker': {
          const k = 0.85 + 0.15 * Math.sin(time * 17 + o.position.x * 10) * Math.sin(time * 23);
          o.scale.setScalar(k);
          o.position.y = a.baseY + Math.sin(time * 9) * 0.02;
          break;
        }
      }
    }
  }
}
