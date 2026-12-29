// Bewegtes Wasser: Shader-Plane über der ganzen Karte (Ozean bis zum Horizont).
// Der Wasser-Shader liest das Terrain-Höhenfeld als DataTexture → Schaumband
// an der Küste, Tiefenfärbung, kein Wasser unter Land (discard).

import * as THREE from 'three';

const WATER_Y = -0.03;
const MARGIN = 10;   // muss zu MARGIN in terrain.js passen

export function buildWater(terrain, sunDir) {
  // bis kurz unter die Himmelskuppel (Radius 6×mapRadius in sky.js) reichen
  const mapRadius = Math.hypot(terrain.size.x, terrain.size.z) * 0.5;
  const pad = mapRadius * 4.5;
  const sx = terrain.size.x + pad * 2;
  const sz = terrain.size.z + pad * 2;

  const geo = new THREE.PlaneGeometry(sx, sz, 48, 48);
  geo.rotateX(-Math.PI / 2);

  const uniforms = Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), {
    time: { value: 0 },
    sunDir: { value: sunDir.clone() },
    heightTex: { value: terrain.waterTex },
    mapHalf: { value: new THREE.Vector2(terrain.half.x + MARGIN, terrain.half.z + MARGIN) },
    mapSize: { value: new THREE.Vector2(terrain.texExtent.x, terrain.texExtent.z) },
    waterY: { value: WATER_Y }
  });

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: true,
    fog: true,
    vertexShader: /* glsl */`
      uniform float time;
      uniform float waterY;
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      varying float vWave;

      float waveH(vec2 p, float t) {
        float a = 0.045 * sin(p.x * 0.9 + t * 1.1)
                + 0.035 * sin(p.y * 1.25 + t * 1.45)
                + 0.03 * sin((p.x + p.y) * 0.62 + t * 0.8)
                + 0.02 * sin((p.x * 1.7 - p.y * 0.9) + t * 2.1);
        return a;
      }

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWave = waveH(wp.xz, time);
        wp.y = waterY + vWave;
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */`
      uniform float time;
      uniform float waterY;
      uniform vec3 sunDir;
      uniform sampler2D heightTex;
      uniform vec2 mapHalf;
      uniform vec2 mapSize;
      #include <fog_pars_fragment>
      varying vec3 vWorld;
      varying float vWave;

      void main() {
        // Terrain-Höhe an dieser Stelle (außerhalb der Karte: tief)
        vec2 uvH = (vWorld.xz + mapHalf) / mapSize;
        float h;
        if (uvH.x < 0.0 || uvH.x > 1.0 || uvH.y < 0.0 || uvH.y > 1.0) {
          h = -4.0;
        } else {
          h = texture2D(heightTex, uvH).r;
        }
        if (h > waterY + 0.015) discard;  // unter Land kein Wasser

        float depth = max(0.0, waterY - h);

        // Wellen-Normal (analytisch aus denselben Wellen)
        vec2 p = vWorld.xz;
        float t = time;
        float dx = 0.045 * 0.9 * cos(p.x * 0.9 + t * 1.1)
                 + 0.03 * 0.62 * cos((p.x + p.y) * 0.62 + t * 0.8)
                 + 0.02 * 1.7 * cos(p.x * 1.7 - p.y * 0.9 + t * 2.1)
                 + 0.03 * sin(p.y * 1.25 + t * 1.45) * 0.0;
        float dz = 0.035 * 1.25 * cos(p.y * 1.25 + t * 1.45)
                 + 0.03 * 0.62 * cos((p.x + p.y) * 0.62 + t * 0.8)
                 - 0.02 * 0.9 * cos(p.x * 1.7 - p.y * 0.9 + t * 2.1);
        // hochfrequente Kräuselung
        float r1 = sin(p.x * 5.1 + t * 2.8) * sin(p.y * 4.7 - t * 2.2);
        float r2 = sin(p.x * 8.3 - t * 3.4) * sin(p.y * 7.9 + t * 2.9);
        dx += r1 * 0.12 + r2 * 0.05;
        dz += r1 * 0.10 - r2 * 0.06;
        vec3 normal = normalize(vec3(-dx, 1.0, -dz));

        // Tiefenfärbung
        vec3 shallow = vec3(0.24, 0.52, 0.55);
        vec3 deep = vec3(0.03, 0.13, 0.25);
        vec3 base = mix(shallow, deep, smoothstep(0.15, 2.2, depth));

        // Fresnel: Himmel + Sonne
        vec3 viewDir = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.0);
        vec3 skyCol = mix(vec3(0.55, 0.71, 0.82), vec3(1.0, 0.85, 0.62), 0.35);
        vec3 col = mix(base, skyCol, clamp(fres * 0.75, 0.0, 0.7));

        // Sonnenglitzer
        vec3 hv = normalize(viewDir + sunDir);
        float spec = pow(max(dot(normal, hv), 0.0), 90.0);
        col += vec3(1.0, 0.9, 0.7) * spec * 0.9;

        // Küstenschaum: Band um die Wasserlinie, animiertes Rauschen
        float foamBand = 1.0 - smoothstep(0.0, 0.34, depth);
        float shore = 1.0 - smoothstep(0.3, 0.02, depth);
        float fn = sin(p.x * 2.3 + p.y * 1.7 + t * 1.6)
                 + sin(p.x * 1.1 - p.y * 2.9 + t * 0.9)
                 + sin(p.x * 5.0 + p.y * 5.0 + t * 2.0) * 0.5;
        float foam = foamBand * clamp(fn * 0.33 + 0.55, 0.0, 1.0);
        foam = max(foam, shore * clamp(fn * 0.2 + 0.5, 0.0, 1.0) * 0.7);
        // Wellenkämme
        foam += smoothstep(0.055, 0.09, vWave) * 0.35;
        col = mix(col, vec3(0.92, 0.96, 0.95), clamp(foam, 0.0, 0.85));

        float alpha = mix(0.78, 0.96, smoothstep(0.0, 0.7, depth));
        gl_FragColor = vec4(col, alpha);
        #include <fog_fragment>
      }
    `
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0;
  mesh.renderOrder = 1;
  mesh.name = 'water';

  return {
    mesh,
    update(t) { uniforms.time.value = t; }
  };
}

export { WATER_Y };
