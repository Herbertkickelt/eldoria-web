// Extrahiert alle GLSL-Shader aus den gfx-Dateien und parst sie (Syntaxcheck).
// Three.js-Built-ins werden vorangestellt, wie der Renderer es zur Laufzeit tut.
import { readFileSync } from 'node:fs';
import { parser } from '@shaderfrog/glsl-parser';

const VS_PRELUDE = `
uniform mat4 modelMatrix; uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix; uniform mat4 viewMatrix;
uniform mat3 normalMatrix; uniform vec3 cameraPosition; uniform bool isOrthographic;
attribute vec3 position; attribute vec3 normal; attribute vec2 uv;
attribute mat4 instanceMatrix; attribute vec3 instanceColor; vec4 gl_Position; float gl_PointSize;`;
const FS_PRELUDE = `
uniform mat4 viewMatrix; uniform vec3 cameraPosition; uniform bool isOrthographic;
varying vec3 vViewPosition; vec4 gl_FragColor; vec2 gl_PointCoord; float gl_FrontFacing;`;

// Die Shader-Dateien verwenden #include <fog_*> (Three.js-Fog-Chunks) – im Test als Deklarationen ersetzen
const FOG_VS = 'uniform vec3 fogColor; varying float vFogDepth;';
const FOG_FS = 'uniform vec3 fogColor; uniform float fogDensity; varying float vFogDepth;';
const files = ['src/gfx/water.js', 'src/gfx/sky.js'];
let n = 0, bad = 0;
for (const f of files) {
  const src = readFileSync(f, 'utf8').replace('${EMBER_MAX_ZONES}', '8');
  const re = /(vertexShader|fragmentShader):\s*\/\* glsl \*\/\s*`([\s\S]*?)`/g;
  let m;
  while ((m = re.exec(src))) {
    const kind = m[1] === 'vertexShader' ? 'vertex' : 'fragment';
    const name = `${f} ${kind}#${n >> 1}`;
    n++;
    const body = m[2].replace(/#include <fog_(vertex|fragment)>/g, '').replace(/#include <fog_pars_(vertex|fragment)>/g, kind === 'vertex' ? FOG_VS : FOG_FS);
    const code = (kind === 'vertex' ? VS_PRELUDE : FS_PRELUDE) + body;
    try {
      const warns = [];
      parser.parse(code, { failOnWarn: true, quiet: true, warn: (w) => warns.push(w) });
      console.log('OK  ', name.padEnd(34), `(${m[2].split('\n').length} Zeilen)`);
    } catch (e) {
      bad++;
      console.log('FAIL', name, '\n    ', String(e.message || e).split('\n').slice(0, 5).join('\n     '));
    }
  }
}
console.log(bad ? `${bad} Shader mit Fehlern` : `alle ${n} Shader syntaktisch OK`);
process.exit(bad ? 1 : 0);
