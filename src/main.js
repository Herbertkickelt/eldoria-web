// Eldoria 3D-Weltkarte – Einstiegspunkt.
// Lädt die Content-Packs, erschafft die Welt (Seed), baut die Szene und
// fährt die Render-Schleife mit adaptivem Qualitäts-Management (60 FPS Ziel).

import * as THREE from 'three';
import content from './data/content.json';
import { generateWorld } from './core/mapgen.js';
import { buildWorldScene } from './gfx/world.js';
import { MapControls } from './controls.js';

const $ = (id) => document.getElementById(id);
const canvas = $('gl');

const QUALITY = {
  high:   { maxPixelRatio: 2.0, shadowMap: 2048, shadows: true },
  medium: { maxPixelRatio: 1.5, shadowMap: 1024, shadows: true }
};

// ---------- Renderer ----------
const renderer = new THREE.WebGLRenderer({
  canvas, antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2('#c4a884', 0.0028);

const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.5, 700);

// ---------- Licht (Sonne wie in sky.js SUN_DIR) ----------
const sun = new THREE.DirectionalLight('#ffe4b8', 2.6);
sun.position.set(-0.62, 0.52, 0.42).multiplyScalar(180);
sun.castShadow = true;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight('#9fb9d8', '#4a3a28', 0.9));
const rim = new THREE.DirectionalLight('#6f8fc8', 0.5);   // kantes Gegenlicht
rim.position.set(0.5, 0.3, -0.6).multiplyScalar(100);
scene.add(rim);

// ---------- State ----------
let world = null;
let worldScene = null;
let controls = null;
let currentQuality = 'high';
let seedOverride = null;
let frameTimes = [];
let lastQualityCheck = 0;
let generating = false;

// ---------- UI ----------
const scenarioSelect = $('scenario');
const infoBox = $('scenario-info');
const PLAYER_HEX = { BLUE: '#3f7fd6', RED: '#d64a3a', GREEN: '#4aa64a', YELLOW: '#e0c04a' };

function fillScenarios() {
  scenarioSelect.innerHTML = '';
  for (const s of content.scenarios) {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = `${s.name} (${s.mapW}×${s.mapH}, ${s.players.length} Spieler)`;
    scenarioSelect.appendChild(opt);
  }
  scenarioSelect.value = content.scenarios[0].id;
  showScenarioInfo();
}

function showScenarioInfo() {
  const s = content.scenarios.find((x) => x.id === scenarioSelect.value);
  if (!s) return;
  const players = s.players.map((p) => {
    const f = content.factions.find((x) => x.id === p.factionId);
    const c = PLAYER_HEX[p.color] || '#ccc';
    return `<span><i class="dot" style="background:${c}; color:${c}"></i>
      <b>${p.name || (f ? f.name : p.factionId)}</b> · ${f ? f.name : p.factionId}${p.isHuman ? ' (du)' : ''}</span>`;
  }).join('');
  infoBox.innerHTML = `
    <div>${s.description || ''}</div>
    <div style="margin-top:6px;color:var(--muted)">${s.mapW}×${s.mapH} Hexes · Seed <b>${(seedOverride ?? s.seed ?? 0) >>> 0}</b></div>
    <div class="players">${players}</div>`;
}

function setQuality(q) {
  currentQuality = q;
  const Q = QUALITY[q];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, Q.maxPixelRatio));
  sun.shadow.mapSize.set(Q.shadowMap, Q.shadowMap);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
}

// ---------- Welt laden ----------
function loadWorld() {
  if (generating) return;
  generating = true;
  const loading = $('loading');
  loading.classList.remove('fade');
  $('loading-text').textContent = 'Welt wird erschaffen …';
  $('menu').classList.add('hidden');
  $('hud').classList.add('hidden');
  tooltip.classList.add('hidden');

  if (worldScene) { worldScene.dispose(); worldScene = null; world = null; }

  // DOM zuerst zeichnen lassen, dann schwere Arbeit
  requestAnimationFrame(() => setTimeout(() => {
    try {
     const scenario = content.scenarios.find((x) => x.id === scenarioSelect.value);
     const t0 = performance.now();
     world = generateWorld(scenario, content, seedOverride);
     $('loading-text').textContent = 'Landschaft wird geformt …';
     worldScene = buildWorldScene(scene, world, currentQuality);
     const genMs = Math.round(performance.now() - t0);

     const size = worldScene.size;
     if (!controls) controls = new MapControls(camera, canvas, { onTap: handleTap });
     controls.target.set(0, 0, 0);
     controls.spherical.radius = Math.max(size.x, size.z) * 0.72;
     controls.spherical.theta = 0.55;
     controls.spherical.phi = 0.92;
     controls.minRadius = 7;
     controls.maxRadius = Math.max(size.x, size.z) * 2.0;
     controls.setBounds(size.x / 2 + 4, size.z / 2 + 4);
     controls.enabled = true;

     const ext = Math.max(size.x, size.z) * 0.72;
     const sc = sun.shadow.camera;
     sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
     sc.near = 40; sc.far = 420; sc.updateProjectionMatrix();

     $('map-name').textContent = `${scenario.name} · Seed ${world.seed}`;
     $('seed-info').textContent = `Seed ${world.seed} · ${genMs} ms`;
     $('legend').innerHTML = scenario.players.map((p) => {
       const f = content.factions.find((x) => x.id === p.factionId);
       const c = PLAYER_HEX[p.color] || '#ccc';
       return `<span><i class="sw" style="background:${c}"></i>${p.name || (f ? f.name : p.factionId)}${p.isHuman ? ' (du)' : ''}</span>`;
     }).join('') + '<span><i class="sw gold"></i>Minen</span>';
     loading.classList.add('fade');
     $('hud').classList.remove('hidden');
    } catch (err) {
     console.error(err);
     $('loading-text').textContent = `Fehler beim Erzeugen der Welt: ${err.message}`;
    }
    generating = false;
  }, 40));
}

// ---------- Picking ----------
const raycaster = new THREE.Raycaster();
const tooltip = $('tooltip');
const KIND_LABEL = {
  TOWN: 'Stadt', MINE: 'Mine', PILE: 'Rohstoffe', CHEST: 'Truhe', ARTIFACT: 'Artefakt',
  GUARD: 'Wächter', BANK: 'Bank', SHRINE: 'Schrein', WHEEL: 'Windmühle', FORT: 'Burg', TEAR: 'Reliquie', BRIDGE: 'Brücke'
};
const RES_NAME = { GOLD: 'Gold', WOOD: 'Holz', ORE: 'Erz', CRYSTAL: 'Kristall', GEMS: 'Edelsteine', AETHER: 'Äther' };
const MINE_NAME = { GOLD: 'Goldmine', WOOD: 'Sägewerk', ORE: 'Erzschacht', CRYSTAL: 'Kristallhöhle', GEMS: 'Edelsteinkluft', AETHER: 'Ätherquelle' };

function handleTap(cx, cy) {
  if ($('menu').classList.contains('hidden') === false) { $('menu').classList.add('hidden'); return; }
  if (!worldScene) return;
  const ndc = new THREE.Vector2((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const roots = worldScene.pickables.map((p) => p.obj);
  const hits = raycaster.intersectObjects(roots, true);
  if (!hits.length) { tooltip.classList.add('hidden'); return; }
  let o = hits[0].object;
  while (o && !roots.includes(o)) o = o.parent;
  if (!o) { tooltip.classList.add('hidden'); return; }
  const entry = worldScene.pickables.find((p) => p.obj === o);
  showTooltip(entry.data, cx, cy);
}

function showTooltip(d, cx, cy) {
  const kind = KIND_LABEL[d.kind] || d.kind;
  let title = d.name || MINE_NAME[d.resource] || kind;
  let body = '';
  if (d.kind === 'TOWN') {
    const f = content.factions.find((x) => x.id === d.factionId);
    body = `<div>${f ? f.name : d.factionId}</div><div class="desc">${f ? f.description : ''}</div>`;
  } else if (d.kind === 'MINE') {
    body = `<div>${RES_NAME[d.resource] || d.resource} · +${d.amount}/Tag</div><div class="desc">Erobern für tägliches Einkommen</div>`;
  } else if (['GUARD', 'BANK', 'FORT', 'TEAR'].includes(d.kind)) {
    const g = (d.guards || []).map((s) => `${s.count}× ${s.name}`).join(', ');
    body = `<div class="guards">⚔ ${g || 'Unbekannte Armee'}</div>`;
    if (d.amount) body += `<div>${RES_NAME[d.resource] || d.resource}: ${d.amount}</div>`;
  } else if (d.amount) {
    body = `<div>${RES_NAME[d.resource] || d.resource}: ${d.amount}</div>`;
  } else if (d.kind === 'SHRINE') {
    body = '<div class="desc">Gewährt dem Helden Erfahrungspunkte</div>';
  } else if (d.kind === 'ARTIFACT') {
    body = '<div class="desc">Wird beim Aufheben ins Heldninventar gelegt</div>';
  } else if (d.kind === 'BRIDGE') {
    body = '<div class="desc">Übergang über das Wasser</div>';
  }
  tooltip.innerHTML = `<div class="kind">${kind}</div><h3>${title}</h3>${body}`;
  tooltip.style.left = `${Math.min(Math.max(cx, 150), window.innerWidth - 150)}px`;
  tooltip.style.top = `${cy}px`;
  tooltip.classList.remove('hidden');
}

// ---------- Events ----------
$('btn-generate').addEventListener('click', () => { seedOverride = null; loadWorld(); });
$('btn-reroll').addEventListener('click', () => {
  seedOverride = (Math.random() * 0xffffffff) >>> 0;
  showScenarioInfo();
  loadWorld();
});
scenarioSelect.addEventListener('change', () => { seedOverride = null; showScenarioInfo(); });
$('btn-menu').addEventListener('click', () => $('menu').classList.remove('hidden'));
$('btn-close-menu').addEventListener('click', () => $('menu').classList.add('hidden'));
$('quality').addEventListener('change', (e) => { setQuality(e.target.value); loadWorld(); });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------- Render-Schleife ----------
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!worldScene) { renderer.render(scene, camera); return; }
  const t = now / 1000;
  controls.update(dt);
  worldScene.update(t, dt, camera);
  renderer.render(scene, camera);

  frameTimes.push(dt);
  if (frameTimes.length > 45) frameTimes.shift();
  if (now - lastQualityCheck > 1500) {
    lastQualityCheck = now;
    const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
    const fps = Math.round(1 / avg);
    $('fps').textContent = `${fps} FPS · ${renderer.info.render.calls} Draw-Calls`;
    // adaptive Pixel-Ratio: unter 52 FPS reduzieren, über 58 wieder anheben
    const Q = QUALITY[currentQuality];
    const pr = renderer.getPixelRatio();
    if (fps < 52 && pr > 0.9) renderer.setPixelRatio(Math.max(0.9, pr - 0.2));
    else if (fps > 58 && pr < Math.min(window.devicePixelRatio, Q.maxPixelRatio)) {
      renderer.setPixelRatio(Math.min(Math.min(window.devicePixelRatio, Q.maxPixelRatio), pr + 0.2));
    }
  }
}

// ---------- Start ----------
fillScenarios();
setQuality('high');
loadWorld();
requestAnimationFrame(loop);
