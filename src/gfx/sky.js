// Atmosphäre: Himmelskuppel mit Sonnen-Glow, driftende Wolken (instanzierte
// Zylinder-Billboards – 1 Draw-Call, immer zur Kamera gedreht), volumetrische
// Lichtstrahlen (additive Fächer um die Sonnenachse) und Glut-Partikel
// (Shader-Points) über den Glut-Zonen der Welt.

import * as THREE from 'three';
import { hexToWorld, ROW_H, HEX_W } from '../core/hexmath.js';

export const SUN_DIR = new THREE.Vector3(-0.62, 0.52, 0.42).normalize();

function radialTexture(stops, size = 128) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [pos, color] of stops) grad.addColorStop(pos, color);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function cloudTexture() {
  const size = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  const blobs = [
    [0.50, 0.56, 0.30, '255,250,244'],
    [0.30, 0.60, 0.20, '255,246,238'],
    [0.70, 0.60, 0.20, '255,246,238'],
    [0.40, 0.44, 0.17, '255,252,248'],
    [0.60, 0.44, 0.16, '255,252,248'],
    [0.50, 0.46, 0.22, '255,255,252'],
    [0.50, 0.68, 0.16, '230,222,214']
  ];
  for (const [bx, by, br, tint] of blobs) {
    const grad = g.createRadialGradient(bx * size, by * size, 0, bx * size, by * size, br * size);
    grad.addColorStop(0, `rgba(${tint},0.75)`);
    grad.addColorStop(0.5, `rgba(${tint},0.35)`);
    grad.addColorStop(1, `rgba(${tint},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildSky(world, quality, heightAt) {
  const group = new THREE.Group();
  group.name = 'sky';
  const mapRadius = Math.hypot(world.w * HEX_W, world.h * ROW_H) * 0.5;
  const rng = world.rng;

  // --- Himmelskuppel ---
  const skyGeo = new THREE.SphereGeometry(1, 32, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sunDir: { value: SUN_DIR.clone() } },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 zenith = vec3(0.12, 0.26, 0.50);
        vec3 horizon = vec3(0.86, 0.64, 0.40);
        vec3 low = vec3(0.22, 0.26, 0.35);
        vec3 col = mix(horizon, zenith, pow(clamp(d.y, 0.0, 1.0), 0.55));
        col = mix(low, col, smoothstep(-0.25, 0.02, d.y));
        float sunAmount = max(dot(d, normalize(sunDir)), 0.0);
        col += vec3(1.0, 0.80, 0.55) * pow(sunAmount, 420.0) * 2.4;
        col += vec3(1.0, 0.70, 0.40) * pow(sunAmount, 20.0) * 0.32;
        col += vec3(1.0, 0.60, 0.35) * pow(sunAmount, 4.0) * 0.08;
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.scale.setScalar(mapRadius * 6);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  group.add(sky);

  // --- Sonne (Sprite, von Terrain verdeckbar) ---
  const sunTex = radialTexture([
    [0, 'rgba(255,242,215,1)'], [0.2, 'rgba(255,220,160,0.85)'],
    [0.5, 'rgba(255,185,120,0.28)'], [1, 'rgba(255,160,90,0)']
  ]);
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunTex, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, transparent: true
  }));
  sunSprite.position.copy(SUN_DIR).multiplyScalar(mapRadius * 4.4);
  sunSprite.scale.setScalar(mapRadius * 1.6);
  group.add(sunSprite);

  // --- Lichtstrahlen: additive Fächer um die Sonnenachse ---
  const rayTex = radialTexture([
    [0, 'rgba(255,236,200,0.6)'], [0.35, 'rgba(255,222,165,0.25)'], [1, 'rgba(255,200,120,0)']
  ]);
  const rays = new THREE.Group();
  const rayCount = quality === 'high' ? 10 : 6;
  const rayBase = new THREE.MeshBasicMaterial({
    map: rayTex, transparent: true, opacity: 0.08,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
  });
  for (let i = 0; i < rayCount; i++) {
    const len = mapRadius * (1.8 + (i % 3) * 0.5);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(mapRadius * (0.35 + (i % 2) * 0.2), len), rayBase.clone());
    plane.position.copy(SUN_DIR).multiplyScalar(mapRadius * 2.5);
    plane.lookAt(0, -2, 0);
    plane.rotateZ((i / rayCount) * Math.PI * 2 + 0.3);
    plane.userData.phase = rng.next() * 10;
    rays.add(plane);
  }
  group.add(rays);

  // --- Wolken: instanzierte Zylinder-Billboards ---
  const cloudCount = quality === 'high' ? 40 : 22;
  const cloudGeo = new THREE.PlaneGeometry(1, 1);
  const cloudTex = cloudTexture();
  const cloudMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: {
      map: { value: cloudTex },
      sunDir: { value: SUN_DIR.clone() },
      tint: { value: new THREE.Color('#fff4e8') },
      shade: { value: new THREE.Color('#8e93a6') }
    },
    vertexShader: /* glsl */`
      uniform vec3 sunDir;
      varying vec2 vUv;
      varying float vShade;
      void main() {
        vUv = uv;
        vec3 center = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 right = (instanceMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz - center;
        vec3 up = (instanceMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz - center;
        // Zylinder-Billboard: rechts-Vektor auf Kamera ausrichten (nur um Y)
        vec3 toCam = cameraPosition - center;
        toCam.y = 0.0;
        float lenR = length(right), lenU = length(up);
        vec3 camRight = vec3(toCam.z, 0.0, -toCam.x);
        float crl = length(camRight);
        camRight = crl > 0.001 ? camRight / crl : vec3(1.0, 0.0, 0.0);
        vec3 wp = center + camRight * position.x * lenR + vec3(0.0, 1.0, 0.0) * position.y * lenU;
        // Schattierung: Seite zur Sonne heller
        vShade = 0.55 + 0.45 * dot(normalize(camRight), normalize(vec3(sunDir.x, 0.0, sunDir.z))) * sign(position.x);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D map;
      uniform vec3 tint;
      uniform vec3 shade;
      varying vec2 vUv;
      varying float vShade;
      void main() {
        vec4 t = texture2D(map, vUv);
        if (t.a < 0.01) discard;
        vec3 col = mix(shade, tint, clamp(vShade + (1.0 - vUv.y) * 0.35, 0.0, 1.0));
        gl_FragColor = vec4(col, t.a * 0.92);
      }
    `
  });
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  clouds.frustumCulled = false;
  clouds.renderOrder = 5;
  const cloudData = [];
  const m = new THREE.Matrix4();
  for (let i = 0; i < cloudCount; i++) {
    cloudData.push({
      x: rng.range(-1.4, 1.4) * mapRadius,
      z: rng.range(-1.4, 1.4) * mapRadius,
      y: 20 + rng.range(0, 14) + mapRadius * 0.08,
      s: mapRadius * rng.range(0.16, 0.42),
      vx: rng.range(0.25, 0.7)
    });
  }
  const writeClouds = () => {
    for (let i = 0; i < cloudData.length; i++) {
      const cd = cloudData[i];
      m.makeScale(cd.s * 1.7, cd.s * 0.8, 1);
      m.setPosition(cd.x, cd.y, cd.z);
      clouds.setMatrixAt(i, m);
    }
    clouds.instanceMatrix.needsUpdate = true;
  };
  writeClouds();
  group.add(clouds);

  // --- Glut-Partikel ---
  const embers = buildEmbers(world, quality, mapRadius, heightAt);
  group.add(embers.points);

  return {
    group, sky,
    update(time, dt, camPos) {
      if (camPos) sky.position.copy(camPos);   // Kuppel folgt der Kamera → stabiler Horizont
      for (const cd of cloudData) {
        cd.x += cd.vx * dt;
        if (cd.x > mapRadius * 1.6) cd.x = -mapRadius * 1.6;
      }
      writeClouds();
      for (const r of rays.children) {
        r.material.opacity = 0.055 + 0.045 * Math.sin(time * 0.35 + r.userData.phase);
      }
      embers.update(time);
    },
    dispose() {
      skyGeo.dispose(); skyMat.dispose();
      sunTex.dispose(); sunSprite.material.dispose();
      rayTex.dispose(); rayBase.dispose();
      for (const r of rays.children) { r.geometry.dispose(); r.material.dispose(); }
      cloudGeo.dispose(); cloudMat.dispose(); cloudTex.dispose(); clouds.dispose();
      embers.dispose();
    }
  };
}

const EMBER_MAX_ZONES = 8;

/** Glut: aufsteigende, flackernde Partikel aus den Glut-Zonen */
function buildEmbers(world, quality, mapRadius, heightAt) {
  const count = quality === 'high' ? 1200 : 500;
  const w = world.w, h = world.h;
  const zones = world.emberZones.slice(0, EMBER_MAX_ZONES).map((z) => {
    const p = hexToWorld(z.x, z.y);
    const x = p.x - (w * HEX_W) / 2, zz = p.z - (h * ROW_H) / 2;
    return { x, z: zz, r: z.r * 1.9, s: z.strength, y: heightAt ? heightAt(x, zz) : 0 };
  });
  if (!zones.length) zones.push({ x: 0, z: 0, r: 0.01, s: 0, y: -5 });   // ohne Glut: unsichtbare Dummy-Zone

  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const zonesIdx = new Float32Array(count);
  const rng = world.rng;
  for (let i = 0; i < count; i++) {
    const zi = Math.floor(rng.next() * zones.length);
    const z = zones[zi];
    const a = rng.range(0, Math.PI * 2);
    const r = Math.sqrt(rng.next()) * z.r;
    positions[i * 3] = z.x + Math.cos(a) * r;
    positions[i * 3 + 1] = z.y + rng.range(0.2, 1.2);
    positions[i * 3 + 2] = z.z + Math.sin(a) * r;
    seeds[i] = rng.next();
    zonesIdx[i] = zi;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geo.setAttribute('aZone', new THREE.BufferAttribute(zonesIdx, 1));

  const strength = new Array(EMBER_MAX_ZONES).fill(0);
  zones.forEach((z, i) => { strength[i] = z.s; });

  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, zoneStrength: { value: strength } },
    vertexShader: /* glsl */`
      uniform float time;
      uniform float zoneStrength[${EMBER_MAX_ZONES}];
      attribute float aSeed;
      attribute float aZone;
      varying float vAlpha;
      varying float vHeat;
      void main() {
        vec3 p = position;
        float life = fract(aSeed + time * (0.022 + aSeed * 0.02));
        float height = 6.0 + aSeed * 6.0;
        p.y += life * height;
        p.x += sin(time * (0.4 + aSeed) + aSeed * 40.0) * (0.3 + life * 1.4);
        p.z += cos(time * (0.3 + aSeed * 0.8) + aSeed * 30.0) * (0.3 + life * 1.4);
        vAlpha = 0.55 + 0.45 * sin(time * (3.0 + aSeed * 6.0) + aSeed * 90.0);
        vAlpha *= sin(life * 3.14159);
        vAlpha *= zoneStrength[int(aZone + 0.5)];
        vHeat = aSeed;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (1.4 + aSeed * 2.4) * (160.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      varying float vAlpha;
      varying float vHeat;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.0, d);
        vec3 hot = vec3(1.0, 0.75, 0.35);
        vec3 cool = vec3(0.80, 0.28, 0.08);
        vec3 col = mix(cool, hot, vHeat);
        gl_FragColor = vec4(col, glow * vAlpha * 0.9);
      }
    `
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.name = 'embers';
  points.renderOrder = 6;

  return {
    points,
    update(time) { mat.uniforms.time.value = time; },
    dispose() { geo.dispose(); mat.dispose(); }
  };
}
