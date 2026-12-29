// Seeded-Zufall + Wert-Rauschen für den Weltgenerator.
// Deterministisch: gleicher Seed + gleiche Scenario-ID = gleiche Welt.

/** FNV-1a-Hash eines Strings → 32-Bit-Seed */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32 PRNG, gibt Funktion zurück, die [0,1) liefert */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rng {
  constructor(seed) {
    this._next = mulberry32(seed);
  }
  /** float in [0,1) */
  next() { return this._next(); }
  /** float in [min,max) */
  range(min, max) { return min + this._next() * (max - min); }
  /** int in [min,max] inklusive */
  int(min, max) { return Math.floor(this.range(min, max + 1)); }
  /** true mit Wahrscheinlichkeit p */
  chance(p) { return this._next() < p; }
  pick(arr) { return arr[Math.floor(this._next() * arr.length)]; }
  shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this._next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}

const fade = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

/** Gitterbasiertes 2D-Wert-Rauschen (seeded, ohne Permutationstabelle) */
export class ValueNoise {
  constructor(seed) {
    this._seed = (seed >>> 0) || 1;
  }
  _grid(ix, iy) {
    // Hash der Gitterkoordinate → [0,1)
    let h = Math.imul(ix, 0x85ebca6b) ^ Math.imul(iy, 0xc2b2ae35) ^ this._seed;
    h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  /** Rauschwert in [0,1] an (x,y) */
  noise(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const a = this._grid(ix, iy), b = this._grid(ix + 1, iy);
    const c = this._grid(ix, iy + 1), d = this._grid(ix + 1, iy + 1);
    const u = fade(fx), v = fade(fy);
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  }
  /** fraktales Rauschen (fBm) in [0,1] */
  fbm(x, y, octaves = 4, lacunarity = 2.0, gain = 0.5) {
    let sum = 0, amp = 1, freq = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.noise(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }
  /** scharfkantiges Ridged-Rauschen in [0,1] (Grate, Berge) */
  ridged(x, y, octaves = 4) {
    let sum = 0, amp = 1, freq = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(this.noise(x * freq, y * freq) * 2 - 1);
      sum += amp * n * n;
      norm += amp;
      amp *= 0.5;
      freq *= 2.1;
    }
    return sum / norm;
  }
}

export { lerp, fade };
