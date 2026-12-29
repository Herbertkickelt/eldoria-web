// Hex-Mathematik: odd-r-Offset, flache Oberseite (flat-top) – identisch zum
// Android-Spiel (core/HexMath.kt). Die Hexes sind nur DATEN-Grundlage; das
// 3D-Terrain wird am Ende kontinuierlich interpoliert (keine Hex-Kanten).

export const HEX = 1.0;            // Hex-"Größe" (Umkreisradius) in Welteinheiten
export const HEX_W = HEX * 1.7320508; // Breite eines flat-top Hex
export const ROW_H = HEX * 1.5;    // Zeilenabstand

/** Hex-Zentrum in Weltkoordinaten (x,z; y ist Höhe) */
export function hexToWorld(x, y) {
  return {
    x: x * HEX_W + ((y & 1) ? HEX_W * 0.5 : 0),
    z: y * ROW_H
  };
}

/** Weltposition → nächstgelegenes Hex (ungerade Zeilen nach rechts versetzt) */
export function worldToHex(wx, wz) {
  const y = Math.round(wz / ROW_H);
  const x = Math.round((wx - ((y & 1) ? HEX_W * 0.5 : 0)) / HEX_W);
  return { x, y };
}

const DIRS_EVEN = [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]];
const DIRS_ODD  = [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]];

/** Nachbar-Hexes (6) innerhalb der Karte w×h */
export function neighbors(x, y, w, h) {
  const dirs = (y & 1) ? DIRS_ODD : DIRS_EVEN;
  const out = [];
  for (const [dx, dy] of dirs) {
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && nx < w && ny >= 0 && ny < h) out.push([nx, ny]);
  }
  return out;
}

/** Hex-Distanz (cube-Konvertierung) */
export function hexDistance(x1, y1, x2, y2) {
  const q1 = x1 - ((y1 - (y1 & 1)) >> 1), r1 = y1;
  const q2 = x2 - ((y2 - (y2 & 1)) >> 1), r2 = y2;
  const dq = q1 - q2, dr = r1 - r2;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
}
