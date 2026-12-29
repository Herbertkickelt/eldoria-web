// Szene: baut die komplette 3D-Welt aus generateWorld() auf – Terrain, Wasser,
// Himmel, Straßen (dem Gelände folgende Bänder), Städte, Minen, Brücken,
// Objekte, Wald und Felsen. Straßen über Wasser-Hexes werden zu Brücken.

import * as THREE from 'three';
import { buildTerrain } from './terrain.js';
import { buildWater, WATER_Y } from './water.js';
import { buildSky, SUN_DIR } from './sky.js';
import {
  buildTown, buildMine, buildFort, buildBridge, buildObject, buildForest, buildRocks, animateGroups, bakeGroup
} from './structures.js';
import { T } from '../core/mapgen.js';
import { HEX_W, ROW_H, hexToWorld, neighbors } from '../core/hexmath.js';

const PLAYER_COLORS = {
  BLUE: '#3f7fd6', RED: '#d64a3a', GREEN: '#4aa64a', YELLOW: '#e0c04a'
};

/** Straßen als Bänder entlang der Hex-Kanten; dem Gelände folgend */
function buildRoads(world, terrain) {
  const { w, h, roads, terrain: ter } = world;
  const half = terrain.half;
  const group = new THREE.Group();
  group.name = 'roads';

  const edges = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!roads[y * w + x]) continue;
      for (const [nx, ny] of neighbors(x, y, w, h)) {
        if (nx < x || (nx === x && ny < y)) continue;
        if (!roads[ny * w + nx]) continue;
        edges.push([x, y, nx, ny]);
      }
    }
  }
  if (!edges.length) return { group, dispose() {} };

  const positions = [], indices = [];
  const width = 0.2;
  let vi = 0;
  for (const [x1, y1, x2, y2] of edges) {
    const a = hexToWorld(x1, y1), b = hexToWorld(x2, y2);
    const ax = a.x - half.x, az = a.z - half.z, bx = b.x - half.x, bz = b.z - half.z;
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;
    const nx = -dz / len, nz = dx / len;
    const steps = Math.max(2, Math.ceil(len / 0.3));
    const start = vi;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = ax + dx * t, pz = az + dz * t;
      const hy = Math.round((pz + half.z) / ROW_H);
      const hx = Math.round((px + half.x - ((hy & 1) ? HEX_W * 0.5 : 0)) / HEX_W);
      const isWater = hx >= 0 && hx < w && hy >= 0 && hy < h && ter[hy * w + hx] === T.WATER;
      const y = isWater ? WATER_Y - 0.4 : terrain.heightAt(px, pz) + 0.05;
      positions.push(px + nx * width, y, pz + nz * width);
      positions.push(px - nx * width, y, pz - nz * width);
      if (s < steps) {
        const k = start + s * 2;
        indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
      vi += 2;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color: '#9a7f58', roughness: 1.0, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  group.add(mesh);
  return { group, dispose() { geo.dispose(); mat.dispose(); } };
}

/**
 * Baut die komplette Szene.
 * @param {THREE.Scene} scene
 * @param {object} world Ergebnis von generateWorld
 * @param {'high'|'medium'} quality
 */
export function buildWorldScene(scene, world, quality = 'high') {
  const rng = world.rng;
  const disposers = [];

  // --- Terrain ---
  const terrain = buildTerrain(world);
  scene.add(terrain.mesh);
  disposers.push(() => {
    scene.remove(terrain.mesh);
    terrain.mesh.geometry.dispose(); terrain.mesh.material.dispose(); terrain.waterTex.dispose();
  });
  const heightAt = terrain.heightAt;

  // --- Wasser ---
  const water = buildWater(terrain, SUN_DIR);
  scene.add(water.mesh);
  disposers.push(() => { scene.remove(water.mesh); water.mesh.geometry.dispose(); water.mesh.material.dispose(); });

  // --- Himmel ---
  const sky = buildSky(world, quality, heightAt);
  scene.add(sky.group);
  disposers.push(() => { scene.remove(sky.group); sky.dispose(); });

  // --- Straßen ---
  const roads = buildRoads(world, terrain);
  scene.add(roads.group);
  disposers.push(() => { scene.remove(roads.group); roads.dispose(); });

  const hexToXZ = (x, y) => {
    const p = hexToWorld(x, y);
    return { x: p.x - terrain.half.x, z: p.z - terrain.half.z };
  };
  const ground = (x, z) => heightAt(x, z);

  const pickables = [];
  const animatedGroups = [];

  // Unsichtbare Picking-Proxies (Raycasting trifft sie, der Renderer überspringt sie)
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  const PROXY = {
    small: new THREE.CylinderGeometry(1.3, 1.3, 2.6, 8),
    tall: new THREE.CylinderGeometry(1.6, 1.6, 4.5, 8),
    town: new THREE.CylinderGeometry(3.9, 3.9, 6.5, 12)
  };
  const addProxy = (data, x, z, kind) => {
    const geo = PROXY[kind] || PROXY.small;
    const m = new THREE.Mesh(geo, proxyMat);
    m.position.set(x, ground(x, z) + geo.parameters.height / 2 - 0.3, z);
    scene.add(m);
    pickables.push({ obj: m, data });
  };

  // --- Städte ---
  const townsGroup = new THREE.Group();
  townsGroup.name = 'towns';
  for (const t of world.towns) {
    const g = buildTown({ ...t, colorHex: PLAYER_COLORS[t.color] || '#fff' });
    const p = hexToXZ(t.x, t.y);
    g.position.set(p.x, ground(p.x, p.z) - 0.05, p.z);
    g.rotation.y = rng.range(0, Math.PI * 2);
    townsGroup.add(g);
    addProxy({ kind: 'TOWN', ...t }, p.x, p.z, 'town');
  }
  bakeGroup(townsGroup);   // alle Städte pro Material verschmelzen → wenige Draw-Calls
  animatedGroups.push(townsGroup);
  scene.add(townsGroup);
  disposers.push(() => disposeGroup(scene, townsGroup));

  // --- Objekte ---
  const objGroup = new THREE.Group();
  objGroup.name = 'objects';
  for (const o of world.objects) {
    const p = hexToXZ(o.x, o.y);
    let g;
    if (o.type === 'MINE') g = buildMine(o, rng);
    else if (o.type === 'FORT') g = buildFort(rng);
    else g = buildObject(o, rng);
    g.position.set(p.x, ground(p.x, p.z) - 0.04, p.z);
    g.rotation.y = rng.range(0, Math.PI * 2);
    objGroup.add(g);
    addProxy({ kind: o.type, ...o }, p.x, p.z,
      ['MINE', 'FORT', 'GUARD', 'TEAR', 'SHRINE', 'BANK', 'WHEEL'].includes(o.type) ? 'tall' : 'small');
  }

  // --- Brücken ---
  for (const b of world.bridges) {
    const p = hexToXZ(b.x, b.y);
    let dir = null;
    for (const [nx, ny] of neighbors(b.x, b.y, world.w, world.h)) {
      if (world.roads[ny * world.w + nx] && world.terrain[ny * world.w + nx] !== T.WATER) { dir = { nx, ny }; break; }
    }
    let angle = 0;
    if (dir) {
      const q = hexToXZ(dir.nx, dir.ny);
      angle = Math.atan2(q.x - p.x, q.z - p.z);
    }
    const g = buildBridge(HEX_W * 1.05);
    g.position.set(p.x, WATER_Y + 0.42, p.z);
    g.rotation.y = angle;
    objGroup.add(g);
  }
  bakeGroup(objGroup);
  animatedGroups.push(objGroup);
  scene.add(objGroup);
  disposers.push(() => disposeGroup(scene, objGroup));

  // --- Wald & Felsen ---
  const forestSpots = [], rockSpots = [];
  for (let y = 0; y < world.h; y++) {
    for (let x = 0; x < world.w; x++) {
      const t = world.terrain[y * world.w + x];
      const p = hexToXZ(x, y);
      if (t === T.FOREST) {
        forestSpots.push({ x: p.x, z: p.z, y: ground(p.x, p.z) });
      } else if (t === T.HILLS || t === T.MOUNTAIN) {
        const n = t === T.MOUNTAIN ? 3 : 1;
        for (let i = 0; i < n; i++) {
          const a = rng.range(0, Math.PI * 2), r = rng.range(0.15, 0.6);
          const sx = p.x + Math.cos(a) * r, sz = p.z + Math.sin(a) * r;
          rockSpots.push({ x: sx, z: sz, y: ground(sx, sz) });
        }
      }
    }
  }
  const forest = buildForest(forestSpots, rng, quality);
  scene.add(forest.group);
  disposers.push(() => { scene.remove(forest.group); forest.dispose(); });
  const rocks = buildRocks(rockSpots, rng);
  scene.add(rocks.group);
  disposers.push(() => { scene.remove(rocks.group); rocks.dispose(); });

  // Proxies + gemeinsame Geometrien/Materialien am Ende freigeben
  const proxies = pickables.map((p) => p.obj);
  disposers.push(() => {
    for (const m of proxies) scene.remove(m);
    for (const g of Object.values(PROXY)) g.dispose();
    proxyMat.dispose();
  });

  const size = terrain.size;
  return {
    terrain, water, sky, pickables, size, hexToXZ,
    update(time, dt, camera) {
      water.update(time);
      sky.update(time, dt, camera ? camera.position : null);
      animateGroups(animatedGroups, time, dt);
    },
    dispose() {
      for (const d of disposers.reverse()) d();
    }
  };
}

/** entfernt Gruppe + disposed alle Geometrien und nicht-geteilten Materialien */
function disposeGroup(scene, group) {
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
    for (const m of mats) if (!m.userData.shared) m.dispose();
  });
  scene.remove(group);
}
