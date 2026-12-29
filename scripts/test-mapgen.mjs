// Laufzeit-Test der Weltgenerierung (Node, kein GL nötig)
import content from '../src/data/content.json' with { type: 'json' };
import { generateWorld, TERRAIN_INFO } from '../src/core/mapgen.js';

const s = content.scenarios[0];
console.time('gen');
const w = generateWorld(s, content, 0);
console.timeEnd('gen');
const cnt = new Array(8).fill(0);
for (const t of w.terrain) cnt[t]++;
console.log('Terrain:', TERRAIN_INFO.map((t, i) => `${t.id}=${cnt[i]}`).join(' '));
console.log('Städte:', w.towns.map((t) => `${t.name}@${t.x},${t.y}`).join(', '));
const types = {};
for (const o of w.objects) types[o.type] = (types[o.type] || 0) + 1;
console.log('Objekte:', JSON.stringify(types));
console.log('Straßen-Hexes:', w.roads.reduce((a, b) => a + b, 0), '| Brücken:', w.bridges.length, '| Glut-Zonen:', w.emberZones.length);
console.log('Seed:', w.seed);
const w2 = generateWorld(s, content, 0);
let same = true;
for (let i = 0; i < w.terrain.length; i++) if (w.terrain[i] !== w2.terrain[i]) same = false;
console.log('Deterministisch:', same && JSON.stringify(w.objects) === JSON.stringify(w2.objects));
for (const sc of content.scenarios) {
  const x = generateWorld(sc, content);
  if (!x.objects.length) console.log('WARN leer:', sc.id);
  if (x.towns.length !== sc.players.length) console.log('WARN Städte:', sc.id);
}
console.log('Alle', content.scenarios.length, 'Szenarien OK');
