// Integrationstest: generateWorld → buildWorldScene → update() ohne WebGL.
// Findet Laufzeitfehler (falsche API, undefined, NaN in Geometrien).
import * as THREE from 'three';

// Canvas-Mock für Wolken-/Sonnen-Texturen
const ctx2d = {
  createRadialGradient: () => ({ addColorStop() {} }),
  fillRect() {}, fill() {}
};
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d })
};

const content = (await import('../src/data/content.json', { with: { type: 'json' } })).default;
const { generateWorld } = await import('../src/core/mapgen.js');
const { buildWorldScene } = await import('../src/gfx/world.js');

let totalCalls = 0;
for (const q of ['high', 'medium']) {
  for (const sc of content.scenarios) {
    const scene = new THREE.Scene();
    const w = generateWorld(sc, content);
    const t0 = performance.now();
    const ws = buildWorldScene(scene, w, q);
    const build = Math.round(performance.now() - t0);
    ws.update(1.0, 0.016);
    ws.update(2.5, 0.016);

    // Draw-Calls schätzen: sichtbare Meshes (ohne Instanzen zu zählen)
    let meshes = 0, instanced = 0, tris = 0, nanFound = 0;
    scene.traverse((o) => {
      if (!o.isMesh && !o.isPoints && !o.isSprite) return;
      if (o.material && o.material.visible === false) return;  // Picking-Proxies
      meshes++;
      if (o.isInstancedMesh) instanced += o.count;
      const g = o.geometry;
      if (g && g.attributes.position) {
        const idx = g.index ? g.index.count : g.attributes.position.count;
        tris += (idx / 3) * (o.isInstancedMesh ? o.count : 1);
        if (o.name === 'terrain') {
          const a = g.attributes.position.array;
          for (let i = 0; i < a.length; i += 37) if (Number.isNaN(a[i])) nanFound++;
          const c = g.attributes.color.array;
          for (let i = 0; i < c.length; i += 41) if (Number.isNaN(c[i])) nanFound++;
        }
      }
    });
    // Höhenbereich
    const hMin = Math.min(...ws.terrain.field), hMax = Math.max(...ws.terrain.field);
    const ok = !nanFound && meshes > 0;
    if (!ok) console.log('FEHLER in', sc.id, 'NaN:', nanFound);
    totalCalls += meshes;
    if (sc.id === 'first_sparks' || q === 'medium')
      console.log(`${q.padEnd(6)} ${sc.id.padEnd(28)} ${build}ms  meshes=${String(meshes).padStart(3)} instanzen=${String(instanced).padStart(4)} tris=${String(Math.round(tris)).padStart(6)} höhe=${hMin.toFixed(2)}..${hMax.toFixed(2)} pickables=${ws.pickables.length} bäume=${w.terrain.filter?.((t)=>t===2).length ?? ''}`);
    // Raycast-Test: Strahl von oben auf die erste Stadt muss den Proxy treffen
    if (ws.pickables.length) {
      scene.updateMatrixWorld(true);
      const rc = new THREE.Raycaster(); const pk = ws.pickables[0];
      rc.set(new THREE.Vector3(pk.obj.position.x, 50, pk.obj.position.z), new THREE.Vector3(0, -1, 0));
      const hit = rc.intersectObjects(ws.pickables.map((p) => p.obj), false);
      if (!hit.length || hit[0].object !== pk.obj) console.log('FEHLER Raycast', sc.id);
    }
    ws.dispose();
  }
}
console.log('OK – alle Szenarien in beiden Qualitätsstufen gebaut, Meshes gesamt:', totalCalls);
