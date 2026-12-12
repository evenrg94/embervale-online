// Copied from assetpipe/face/face_shader.js (character modeller) by assetpipe/tools; edit the source there and re-copy.
// Embervale face decal material: toon-lit face atlas with runtime-tintable iris + brows and an eye brightness floor.
// Atlas layout: see face/out/face_atlas.json (5 expression rows, colour in u 0..0.5, mask in u 0.5..1:
// R = iris tint, G = brow tint, B = eye emissive floor).
// Usage (after S.toonifyGLTF or instead of its 'face' role):
//   import { faceMaterial, setExpression, EXPR } from './face_shader.js';
//   mesh.material = faceMaterial(S, mesh.material.map, { iris: 0xffa040, brow: 0x5a3020 });
//   setExpression(mesh.material, 'happy');
// One material per character (the texture is cloned so the expression offset is per character).
import * as THREE from 'three';

export const EXPR = ['neutral', 'blink', 'happy', 'angry', 'hurt', 'surprised'];   // 'angry' = determined (v3)
export const EXPR_ALIAS = { determined: 'angry' };
const ROW = 170 / 1024;

export function faceMaterial(S, map, o = {}) {
  const tex = map.clone();
  tex.needsUpdate = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  const U = { uIris: { value: new THREE.Color(o.iris ?? 0xffa040) }, uBrow: { value: new THREE.Color(o.brow ?? 0x5a3020) } };
  // not cached by S.toonMat (per-character uniforms): build a toon material directly through S.toonMat's patch hook
  const m = S.toonMat(0xffffff, {
    map: tex, shade: S.SHADE.skin, rim: false, transparent: true, depthWrite: false, polygonOffset: true,
    emissive: 0xffffff, ei: 0.38, patchKey: 'evFace',
    patch: (sh) => {
      sh.fragmentShader = 'uniform vec3 uIris; uniform vec3 uBrow;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', `
          vec4 evCol = texture2D( map, vMapUv );
          vec4 evMask = texture2D( map, vMapUv + vec2( 0.5, 0.0 ) );
          float evL = dot( evCol.rgb, vec3( 0.299, 0.587, 0.114 ) );
          evCol.rgb = mix( evCol.rgb, uIris * clamp( evL * 2.1, 0.0, 1.6 ), evMask.r );
          evCol.rgb = mix( evCol.rgb, uBrow, evMask.g );
          diffuseColor *= evCol;`)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= evCol.rgb * evMask.b;');
    },
  });
  // toonMat caches by options; give each character its own clone so uniforms + texture offset are independent
  const mm = m.clone();
  mm.onBeforeCompile = function (sh, r) { m.onBeforeCompile(sh, r); Object.assign(sh.uniforms, this.userData.face.U); };
  mm.customProgramCacheKey = m.customProgramCacheKey;
  mm.userData.styleUniforms = m.userData.styleUniforms;
  mm.map = tex;
  mm.emissiveMap = null;
  mm.userData.face = { tex, U };
  return mm;
}

export function setExpression(mat, e) {
  const row = typeof e === 'number' ? e : Math.max(0, EXPR.indexOf(EXPR_ALIAS[e] || e));
  mat.userData.face.tex.offset.y = row * ROW;
}
export function setIris(mat, hex) { mat.userData.face.U.uIris.value.set(hex); }
export function setBrow(mat, hex) { mat.userData.face.U.uBrow.value.set(hex); }
