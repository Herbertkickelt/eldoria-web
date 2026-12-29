import content from '../src/data/content.json' with { type: 'json' };
import { generateWorld } from '../src/core/mapgen.js';
const sc = content.scenarios.find(s => s.id === (process.argv[2] || 'first_sparks'));
const w = generateWorld(sc, content);
const ch = ['.', ':', 'f', 'n', '^', '~', 's', '*'];
const towns = new Set(w.towns.map(t => t.y*w.w+t.x));
const objs = new Map(); for (const o of w.objects) objs.set(o.y*w.w+o.x, o.type[0]);
for (let y = 0; y < w.h; y++) {
  let row = (y%2 ? ' ' : '') + '';
  for (let x = 0; x < w.w; x++) {
    const i = y*w.w+x;
    let c = towns.has(i) ? 'T' : (objs.has(i) ? objs.get(i) : ch[w.terrain[i]]);
    if (w.roads[i] && !towns.has(i)) c = w.terrain[i]===5 ? '=' : '#';
    row += c + ' ';
  }
  console.log(row);
}
