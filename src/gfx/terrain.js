// Nahtloses 3D-Terrain: Die Hex-Daten werden zu einem kontinuierlichen
// Höhenfeld interpoliert (IDW-Kernel + Ridged-Noise für plastische Gebirge,
// bilaterale Glättung hält Steilküsten scharf). Es gibt KEINE Hex-Kanten –
// das Gitter ist nur die unsichtbare Datenbasis.

import * as THREE from 'three';
import { T, TERRAIN_INFO } from '../core/mapgen.js';
import { HEX_W, ROW_H, hexToWorld } from '../core/hexmath.js';

const KERNEL_R = 1.62;   // Einflussradius eines Hex-Zentrums (Weltkoordinaten)
const WATER_SHARP = 1.9; // Wasser-Influss wird gestaucht → schärfere Küsten
const MARGIN = 10;       // Gitter-Rand über die Karte hinaus (Insel-Abfall bis unter den Meeresspiegel)

// Farbpaletten je Terrain (Basis + Variante für natürliche Durchmischung)
const PALETTE = {
  [T.GRASS]:    ['#4a6336', '#5b7a41', '#3f5730'],
  [T.SAND]:     ['#b09a66', '#c2ac74', '#9a855a'],
  [T.FOREST]:   ['#31502a', '#28421f', '#3b5c31'],
  [T.HILLS]:    ['#6e7248', '#7c8152', '#61654a'],
  [T.MOUNTAIN]: ['#7b7f88', '#8b8f98', '#676b74'],
  [T.WATER]:    ['#29566b', '#29566b', '#29566b'],
  [T.SWAMP]:    ['#3f4f39', '#48593e', '#37452f'],
  [T.SNOW]:     ['#dfe7ec', '#eef3f6', '#cfd9df']
};

const ROCK_LOW = new THREE.Color('#5c5f66');
const ROCK_HIGH = new THREE.Color('#9aa0a8');
const SNOW = new THREE.Color('#eef3f7');
const BED = new THREE.Color('#1f4555');

/**
 * Baut Höhenfeld + Terrain-Mesh aus der Hex-Welt.
 * @returns {{mesh, heightAt, field, waterTex, size, origin}}
 */
export function buildTerrain(world) {
  const { w, h, terrain, noise } = world;
  const mapX = w * HEX_W, mapZ = h * ROW_H;
  const halfX = mapX / 2, halfZ = mapZ / 2;
  const maxDim = Math.max(mapX, mapZ);
  const step = Math.max(0.34, maxDim / 208);
  const nx = Math.floor((mapX + 2 * MARGIN) / step) + 1;
  const nz = Math.floor((mapZ + 2 * MARGIN) / step) + 1;

  // --- Hex-Zentrum: Höhe + Farbe vorberechnen ---
  const hexElev = new Float32Array(w * h);
  const hexCol = new Float32Array(w * h * 3);
  const hexPos = new Float32Array(w * h * 2);
  const c = new THREE.Color();
  const nD = noise.detail, nC = noise.color;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const t = terrain[i];
      const info = TERRAIN_INFO[t];
      const px = x * 0.9, py = y * 0.9;
      let e = info.elev;
      switch (t) {
        case T.WATER: e = -1.1 - nD.fbm(px + 7, py + 3, 3) * 0.55; break;
        case T.GRASS: e = 0.05 + nD.fbm(px + 11, py + 5, 3) * 0.09; break;
        case T.FOREST: e = 0.11 + nD.fbm(px + 3, py + 9, 3) * 0.07; break;
        case T.SAND: e = 0.01 + nD.fbm(px + 1, py + 1, 2) * 0.03; break;
        case T.SWAMP: e = -0.04 + nD.fbm(px + 5, py + 7, 2) * 0.05; break;
        case T.HILLS: e = 0.48 + nD.fbm(px + 9, py + 2, 3) * 0.3; break;
        case T.MOUNTAIN: {
          const r = nD.ridged(px * 1.9 + 4, py * 1.9 + 6, 3);
          e = 2.0 + r * 2.1;
          break;
        }
        case T.SNOW: e = 2.6 + nD.ridged(px * 1.7 + 2, py * 1.7 + 8, 3) * 1.3; break;
      }
      hexElev[i] = e;
      const pal = PALETTE[t];
      const pick = pal[(x * 7 + y * 13) % pal.length];
      c.set(pick);
      const jitter = 0.86 + nC.noise(px * 2.3 + 40, py * 2.3 + 17) * 0.28;
      hexCol[i * 3] = c.r * jitter;
      hexCol[i * 3 + 1] = c.g * jitter;
      hexCol[i * 3 + 2] = c.b * jitter;
      const wp = hexToWorld(x, y);
      hexPos[i * 2] = wp.x - halfX;
      hexPos[i * 2 + 1] = wp.z - halfZ;
    }
  }

  // Nachbarn-Tabelle je Hex (für Kernel-Sampling)
  const hexNbr = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const list = [];
      const odd = y & 1;
      const dirs = odd
        ? [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]]
        : [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]];
      list.push(y * w + x);
      for (const [dx, dy] of dirs) {
        const nx2 = x + dx, ny2 = y + dy;
        if (nx2 >= 0 && nx2 < w && ny2 >= 0 && ny2 < h) list.push(ny2 * w + nx2);
      }
      hexNbr.push(list);
    }
  }

  // --- Höhenfeld sampeln ---
  const field = new Float32Array(nx * nz);
  const tmpNear = new Int32Array(9);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const wx = -halfX - MARGIN + i * step;
      const wz = -halfZ - MARGIN + j * step;
      // nächstes Hex + Nachbarn
      const hy = Math.round((wz + halfZ) / ROW_H);
      const hx = Math.round((wx + halfX - ((hy & 1) ? HEX_W * 0.5 : 0)) / HEX_W);
      let cnt = 0;
      for (let dy = -1; dy <= 1 && cnt < 9; dy++) {
        for (let dx = -1; dx <= 1 && cnt < 9; dx++) {
          const cx = hx + dx, cy = hy + dy;
          if (cx < 0 || cx >= w || cy < 0 || cy >= h) continue;
          tmpNear[cnt++] = cy * w + cx;
        }
      }
      let sum = 0, wsum = 0, waterSum = 0, waterW = 0, mountSum = 0, mountW = 0;
      for (let k = 0; k < cnt; k++) {
        const hi = tmpNear[k];
        const dx = wx - hexPos[hi * 2];
        const dz = wz - hexPos[hi * 2 + 1];
        const d = Math.sqrt(dx * dx + dz * dz);
        const isWater = terrain[hi] === T.WATER;
        const isMount = terrain[hi] === T.MOUNTAIN || terrain[hi] === T.SNOW;
        const dd = isWater ? d * WATER_SHARP : d;
        let wgt = 1 - dd / KERNEL_R;
        if (wgt <= 0) continue;
        wgt = wgt * wgt;
        sum += hexElev[hi] * wgt;
        wsum += wgt;
        if (isWater) { waterSum += wgt; }
        if (isMount) { mountSum += wgt; }
        waterW += isWater ? wgt : 0;
        mountW += isMount ? wgt : 0;
      }
      let height = wsum > 0 ? sum / wsum : 0;
      const waterFrac = wsum > 0 ? waterW / wsum : 0;
      const mountFrac = wsum > 0 ? mountW / wsum : 0;

      // Ridged-Noise macht Gebirge plastisch (Grate statt Buckeln)
      if (mountFrac > 0.05) {
        const r = nD.ridged(wx * 0.5 + 31, wz * 0.5 + 47, 4);
        height += mountFrac * r * 0.9;
      }
      // Feindetail überall (auf Wasser kaum)
      const land = 1 - Math.min(1, waterFrac * 2);
      height += (nD.fbm(wx * 0.34 + 61, wz * 0.34 + 13, 3) - 0.5) * 0.22 * land;

      // Insel-Abfall am Kartenrand: Ozean rund um die Welt
      const ex = Math.max(Math.abs(wx) - halfX + 0.3, 0);
      const ez = Math.max(Math.abs(wz) - halfZ + 0.3, 0);
      const edge = Math.max(ex, ez);
      if (edge > 0) {
        const f = Math.min(1, edge / 7.0);
        height = height * (1 - f) + (-2.6) * f;
      }
      field[j * nx + i] = height;
    }
  }

  // --- Bilaterale Glättung: ebene Flächen weich, Klippen bleiben scharf ---
  const tmp = new Float32Array(field.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const idx = j * nx + i;
        const hc = field[idx];
        let sum = hc, wsum = 1;
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            if (!di && !dj) continue;
            const ni = i + di, nj = j + dj;
            if (ni < 0 || ni >= nx || nj < 0 || nj >= nz) continue;
            const hn = field[nj * nx + ni];
            const dh = Math.abs(hc - hn);
            const wgt = Math.exp(-(dh * dh) / (0.16));
            sum += hn * wgt;
            wsum += wgt;
          }
        }
        tmp[idx] = sum / wsum;
      }
    }
    field.set(tmp);
  }

  // --- Geometrie + Vertexfarben ---
  const vcount = nx * nz;
  const positions = new Float32Array(vcount * 3);
  const colors = new Float32Array(vcount * 3);
  const col = new THREE.Color();
  const rockCol = new THREE.Color();
  const beach = new THREE.Color('#b7a173');
  const step2 = step * 2;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const idx = j * nx + i;
      const wx = -halfX - MARGIN + i * step;
      const wz = -halfZ - MARGIN + j * step;
      const hc = field[idx];

      // Steigung aus Differenzen (zentral)
      const hl = field[j * nx + Math.max(0, i - 1)];
      const hr = field[j * nx + Math.min(nx - 1, i + 1)];
      const hu = field[Math.max(0, j - 1) * nx + i];
      const hd = field[Math.min(nz - 1, j + 1) * nx + i];
      const gx = (hr - hl) / step2;
      const gz = (hd - hu) / step2;
      const slope = Math.sqrt(gx * gx + gz * gz); // 0 = flach
      const normalY = 1 / Math.sqrt(1 + gx * gx + gz * gz);

      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = hc;
      positions[idx * 3 + 2] = wz;

      // Biome-Farbe: Kernel-gewichtete Mischung der Hex-Farben
      let r = 0, g = 0, b = 0, cw = 0;
      const hy = Math.round((wz + halfZ) / ROW_H);
      const hx = Math.round((wx + halfX - ((hy & 1) ? HEX_W * 0.5 : 0)) / HEX_W);
      let cnt = 0;
      for (let dy = -1; dy <= 1 && cnt < 9; dy++) {
        for (let dx = -1; dx <= 1 && cnt < 9; dx++) {
          const cx = hx + dx, cy = hy + dy;
          if (cx < 0 || cx >= w || cy < 0 || cy >= h) continue;
          const hi = cy * w + cx;
          const ddx = wx - hexPos[hi * 2];
          const ddz = wz - hexPos[hi * 2 + 1];
          const d = Math.sqrt(ddx * ddx + ddz * ddz);
          const isWater = terrain[hi] === T.WATER;
          const dd = isWater ? d * WATER_SHARP : d;
          let wgt = 1 - dd / KERNEL_R;
          if (wgt <= 0) continue;
          wgt = wgt * wgt;
          r += hexCol[hi * 3] * wgt;
          g += hexCol[hi * 3 + 1] * wgt;
          b += hexCol[hi * 3 + 2] * wgt;
          cw += wgt;
          cnt++;
        }
      }
      if (cw > 0) { r /= cw; g /= cw; b /= cw; }
      else { r = BED.r; g = BED.g; b = BED.b; }   // außerhalb der Karte: Seegrund

      col.setRGB(r, g, b);   // Hex-Farben sind bereits linear (Color.set konvertiert)

      // Fels an Steilhängen (Klippen!)
      if (slope > 0.85) {
        const rockT = Math.min(1, (slope - 0.85) / 0.9);
        rockCol.copy(ROCK_LOW).lerp(ROCK_HIGH, Math.min(1, Math.max(0, (hc - 0.2) / 2.2)));
        col.lerp(rockCol, rockT * 0.92);
      }
      // Schneegrenze (nur flächige Partien)
      const snowLine = 3.05 - nC.fbm(wx * 0.16 + 7, wz * 0.16 + 3, 2) * 0.55;
      if (hc > snowLine - 0.45 && normalY > 0.72) {
        const st = Math.min(1, (hc - (snowLine - 0.45)) / 0.8);
        col.lerp(SNOW, st * 0.94);
      }
      // Strand heller am Wasserufer
      if (hc > -0.16 && hc < 0.09 && slope < 0.5) {
        col.lerp(beach, 0.45);
      }
      // Seegrund abdunkeln
      if (hc < -0.12) {
        const dt = Math.min(1, (-0.12 - hc) / 1.2);
        col.lerp(BED, dt * 0.85);
      }
      // sanfte Helligkeitsvariation
      const vj = 0.9 + nC.fbm(wx * 0.42 + 90, wz * 0.42 + 55, 2) * 0.22;
      col.multiplyScalar(vj);

      colors[idx * 3] = col.r;
      colors[idx * 3 + 1] = col.g;
      colors[idx * 3 + 2] = col.b;
    }
  }

  // Indices
  const quads = (nx - 1) * (nz - 1);
  const indices = vcount > 65535 ? new Uint32Array(quads * 6) : new Uint16Array(quads * 6);
  let ii = 0;
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, cIdx = a + nx, d = cIdx + 1;
      indices[ii++] = a; indices[ii++] = cIdx; indices[ii++] = b;
      indices[ii++] = b; indices[ii++] = cIdx; indices[ii++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = 'terrain';

  // Höhen-Textur für den Wasser-Shader (Schaum + Tiefe).
  // HalfFloat statt Float: R16F ist in WebGL2 kern-seitig linear filterbar
  // (R32F bräuchte OES_texture_float_linear – auf Mali-GPUs oft fehlend).
  const half = new Uint16Array(field.length);
  for (let i = 0; i < field.length; i++) half[i] = THREE.DataUtils.toHalfFloat(field[i]);
  const waterTex = new THREE.DataTexture(half, nx, nz, THREE.RedFormat, THREE.HalfFloatType);
  waterTex.minFilter = THREE.LinearFilter;
  waterTex.magFilter = THREE.LinearFilter;
  waterTex.unpackAlignment = 1;   // 2-Byte-Texel, ungerade Breite möglich
  waterTex.needsUpdate = true;

  /** bilineare Höhenabfrage in Weltkoordinaten */
  function heightAt(wx, wz) {
    const fi = (wx + halfX + MARGIN) / step;
    const fj = (wz + halfZ + MARGIN) / step;
    const i0 = Math.max(0, Math.min(nx - 2, Math.floor(fi)));
    const j0 = Math.max(0, Math.min(nz - 2, Math.floor(fj)));
    const tx = Math.max(0, Math.min(1, fi - i0));
    const tz = Math.max(0, Math.min(1, fj - j0));
    const h00 = field[j0 * nx + i0], h10 = field[j0 * nx + i0 + 1];
    const h01 = field[(j0 + 1) * nx + i0], h11 = field[(j0 + 1) * nx + i0 + 1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }

  return {
    mesh,
    heightAt,
    field,
    waterTex,
    step, nx, nz,
    size: { x: mapX, z: mapZ },
    half: { x: halfX, z: halfZ },
    texExtent: { x: mapX + 2 * MARGIN, z: mapZ + 2 * MARGIN }   // Umfang der Höhen-Textur
  };
}

/** Hex-Koordinate → Welt-Position (Terrain-Offset eingerechnet) */
export function hexPosition(world, hx, hy) {
  const p = hexToWorld(hx, hy);
  return {
    x: p.x - world.terrainHalf.x,
    z: p.z - world.terrainHalf.z
  };
}
