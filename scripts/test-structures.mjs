// Test: Strukturen bauen + Verschmelzen (Draw-Call-Zählung) ohne WebGL
import * as THREE from 'three';
import { buildTown, buildMine, buildFort, buildBridge, buildObject, buildForest, buildRocks, animateGroups } from '../src/gfx/structures.js';
import { Rng } from '../src/core/rng.js';

const rng = new Rng(42);
let total = 0, before = 0;
function count(group) {
  let n = 0; group.traverse((o) => { if (o.isMesh) n++; }); return n;
}
function check(name, g) {
  const n = count(g);
  total += n;
  let verts = 0;
  g.traverse((o) => { if (o.isMesh) verts += o.geometry.attributes.position.count; });
  console.log(`${name.padEnd(16)} ${String(n).padStart(3)} Meshes  ${String(verts).padStart(6)} Verts  anims=${(g.userData.anims || []).length}`);
  // Sanity: kein NaN in Geometrie
  g.traverse((o) => {
    if (!o.isMesh) return;
    const a = o.geometry.attributes.position.array;
    for (let i = 0; i < a.length; i += 97) if (Number.isNaN(a[i])) { console.log('  NaN in', name); break; }
  });
}

const town = buildTown({ id: 't0', name: 'Lichtwacht', factionId: 'sonnenbund', color: 'BLUE', colorHex: '#3f7fd6' });
check('town', town);
const townMeshesRaw = count(town);
// Roh-Zählung ohne Bake zum Vergleich
const g2 = buildTown({ id: 't1', name: 'X', factionId: 'aschenpakt', color: 'RED', colorHex: '#f00' });
check('town (2)', g2);

for (const r of ['GOLD', 'WOOD', 'ORE', 'CRYSTAL', 'GEMS', 'AETHER']) check('mine ' + r, buildMine({ resource: r }, rng));
check('fort', buildFort());
check('bridge', buildBridge(1.82));
for (const t of ['CHEST', 'PILE', 'ARTIFACT', 'SHRINE', 'WHEEL', 'BANK', 'TEAR', 'GUARD']) {
  check(t.toLowerCase(), buildObject({ type: t, resource: t === 'CHEST' || t === 'BANK' ? 'GOLD' : 'WOOD', amount: 500 }, rng));
}
const forest = buildForest(Array.from({ length: 40 }, (_, i) => ({ x: i * 0.1, z: 0, y: 0.1 })), rng, 'high');
check('forest(40 hex)', forest.group);
check('rocks(30)', buildRocks(Array.from({ length: 30 }, (_, i) => ({ x: i * 0.1, z: 0, y: 1 })), rng).group);

// Animationsschritt ohne Fehler
animateGroups([town, g2], 1.0, 0.016);
animateGroups([town], 2.0, 0.016);
const cloth = town.userData.anims.find((a) => a.userData.animated.type === 'flag');
const zs = cloth.geometry.attributes.position.array;
const varied = new Set(); for (let i = 2; i < zs.length; i += 3) varied.add(zs[i].toFixed(3));
console.log('Fahne: verschiedene z-Auslenkungen =', varied.size, '(>1 erwartet)');

// Bounding-Boxen plausibel? (Stadt sollte ~±3.5 breit sein)
const bb = new THREE.Box3().setFromObject(town);
console.log('Stadt BBox:', bb.min.toArray().map((v) => v.toFixed(2)).join(','), '→', bb.max.toArray().map((v) => v.toFixed(2)).join(','));
console.log('Gesamt Meshes in diesem Test:', total);
