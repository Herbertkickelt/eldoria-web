import content from '../src/data/content.json' with { type: 'json' };
import { generateWorld } from '../src/core/mapgen.js';
const agg = new Array(8).fill(0); let bridges = 0, total = 0;
for (const sc of content.scenarios) {
  const w = generateWorld(sc, content);
  for (const t of w.terrain) agg[t]++;
  bridges += w.bridges.length; total++;
}
console.log('Ø pro Szenario:', ['grass','sand','forest','hills','mountain','water','swamp','snow'].map((n,i)=>`${n}=${(agg[i]/total).toFixed(1)}`).join(' '), '| Brücken gesamt:', bridges);
