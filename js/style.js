// Embervale Online - shared art-direction toolkit (owned by the Art Director).
// "Warm hearth, teal dusk": anime-realistic fantasy (Fiesta colour x Final Fantasy proportions x Diablo heft) with an
// ember/lantern identity. Heroes ~6.75 heads tall, cel-shaded with soft ramps, rim light and AO-ish grounding.
// Everything is procedural, cached and cheap: materials/textures are created once per key and shared.
// Import from any module:  import * as S from './style.js';
// See /home/claude/tools/STYLE-GUIDE.md for the rules behind these numbers.
import * as THREE from 'three';

const C = (h) => new THREE.Color(h);
const cache = new Map();
const once = (key, fn) => { let v = cache.get(key); if (v === undefined) { v = fn(); cache.set(key, v); } return v; };
export const css = (hex, f = 1) => '#' + C(hex).multiplyScalar(f).getHexString();
export const rgba = (hex, a, f = 1) => { const c = C(hex).multiplyScalar(f); return `rgba(${Math.min(255, c.r * 255) | 0},${Math.min(255, c.g * 255) | 0},${Math.min(255, c.b * 255) | 0},${a})`; };
export const mix = (a, b, t) => C(a).lerp(C(b), t).getHex();
export const darken = (c, f = 0.7) => C(c).multiplyScalar(f).getHex();
export const lighten = (c, f = 0.3) => mix(c, 0xffffff, f);
/** hue-shifted shade (anime shadows shift toward warm red/violet instead of going grey) */
export const shade = (c, f = 0.7, toward = 0x6a2a4a) => mix(darken(c, f), toward, 0.18);
const rng = (s) => () => { s = (s * 16807 + 11) % 2147483647; return (s % 10000) / 10000; };

// =====================================================================================
// PALETTES
// =====================================================================================
/** Embervale identity colours. Amber/ember = warmth, light, reward. Teal = magic, water, shade, calm. */
export const PAL = {
  ember: 0xff6a2a, amber: 0xffb547, gold: 0xf2c040, goldDeep: 0xc88a2a, hearth: 0xd8452a, flame: 0xffd27a,
  teal: 0x2fb3a6, tealDeep: 0x1d6f73, tealLight: 0x8ae6d8, sky: 0x5ab4ff, cream: 0xfff1d6, parchment: 0xf2e2bc,
  ink: 0x2a1610, inkCool: 0x1c1a2e, night: 0x3a2e5e, rose: 0xff8aa0, leaf: 0x6ac24a, moss: 0x3e8a4a,
  skinLight: 0xffe0c8, skin: 0xf8d2b4, skinTan: 0xe0a878, skinDeep: 0xa86a48, steel: 0xc4ccd8, bronze: 0xc0823a,
};
/** shadow tints used by the toon ramp (multiplied into the shaded bands) */
export const SHADE = {
  warm: 0xffcfc0,   // default: warm rose shadow (cloth, wood, leather)
  skin: 0xffb8b0,   // skin: pink-red subsurface feel
  hair: 0xd8b8e0,   // hair: slight violet
  metal: 0xc8c0ff,  // metal: cool violet so gold/steel keep contrast
  foliage: 0x9fe0d4,// nature: teal shade (Embervale signature: amber light, teal shadow)
  stone: 0xc8d4ff,  // stone: cool blue-violet
  monster: 0xe0c0e8,
  painted: 0xffc8b8,     // v3: soft warm peach shadow for painted albedo (skin, cloth, leather)
  paintedHair: 0xf0b8c8, // v3: warm rose shadow on hair
  paintedMetal: 0xd8c8f0,// v3: light lilac shadow on painted metal (no chrome)
};
/** v3 painted mode (ART-DIRECTION-v3): 2 soft bands, warm shadow, gentle rim, no plastic specular, painted metal, crisp hair ring */
export const PAINTED = { ramp: 'painted', rim: 0.22, hairRing: { width: 0.016, strength: 0.85, color: 0xfffaf0 }, metal: { lo: 0.9, hi: 1.12, size: 0.965, spec: 0.35 }, outline: 0.012, outlineColor: 0x4a2418 };
/** per-class identity: primary cloth/armour, secondary, trim metal, gem, hair suggestions, eye colours */
export const CLASS_PAL = {
  fighter: { primary: 0xc8322a, secondary: 0x3a2a3a, cloth: 0x8a1e24, trim: 0xf2c040, gem: 0xff6a2a, steel: 0xd0d6e2, leather: 0x8a5432, hair: [0xd8322a, 0xff8a3a, 0x3a2420], eyes: [0xffa040, 0xd83a2a] },
  cleric: { primary: 0xfbf4e4, secondary: 0x2f8cff, cloth: 0xffffff, trim: 0xf2c040, gem: 0x4ad8ff, steel: 0xe8ecf4, leather: 0xb08a5a, hair: [0xffd86a, 0xfff0c8, 0xffa8c8], eyes: [0x3aa8ff, 0x2fb3a6] },
  archer: { primary: 0x3e8a4a, secondary: 0x8a5432, cloth: 0x2e6a3a, trim: 0xd8a24a, gem: 0x5aff9a, steel: 0xb8c0b0, leather: 0x9a6038, hair: [0x3a2420, 0x6a3a20, 0x2a6a3a], eyes: [0x4ad86a, 0xc88a2a] },
  mage: { primary: 0x6a3ad8, secondary: 0x241a4a, cloth: 0x4a2aa8, trim: 0xf2c040, gem: 0xd84aff, steel: 0xc8c0e8, leather: 0x5a3a5a, hair: [0x8a4ad8, 0xff8ab8, 0xd8dce8], eyes: [0xb04aff, 0x2fb3a6] },
};
/** gear-tier language (see STYLE-GUIDE "Gear tiers"). ornament: 0..4, trim: metal used, gem: emissive gem count */
export const TIER = {
  hide: { ornament: 0, trim: 0x8a5a36, metal: 'bronze', gems: 0, glow: 0, note: 'stitched hide, fur cuffs, rope ties, one bronze buckle' },
  plated: { ornament: 1, trim: 0xc4ccd8, metal: 'steel', gems: 0, glow: 0, note: 'riveted steel plates over leather, single trim line' },
  set: { ornament: 2, trim: 0xf2c040, metal: 'gold', gems: 1, glow: 0.6, note: 'class colour + gold filigree trim, one ember gem focal point, cape/tabard with pattern' },
  setHigh: { ornament: 3, trim: 0xf2c040, metal: 'gold', gems: 3, glow: 1.0, note: 'layered pauldrons, scrollwork, 3 gems, glowing seams' },
  pvp: [ // bracket sets 1-9 / 10-17 / 18-25 / 26-35 : Warfront banners - iron&red -> silver&blue -> white&crimson -> gold&ember
    { name: 'Recruit', base: 0x7a4a2a, trim: 0xb07a3a, gem: 0xc8303a, metal: 'bronze' },
    { name: 'Skirmisher', base: 0xc8ccd4, trim: 0x3a8aff, gem: 0x3a8aff, metal: 'steel' },
    { name: 'Vanguard', base: 0xeef0f6, trim: 0xe8203a, gem: 0xe8203a, metal: 'silver' },
    { name: 'Warlord', base: 0x2a1a20, trim: 0xf2c040, gem: 0xff7a2a, metal: 'gold' },
    { name: 'Stormguard', base: 0x1a3a5a, trim: 0x3ac0ff, gem: 0x8fe8ff, metal: 'steel' }, // Lv36-47
    { name: 'Sunspire', base: 0xf4ecd8, trim: 0xffd86a, gem: 0xfff0a8, metal: 'gold' }, // Lv48-60
  ],
};
/**
 * Per-zone art direction. sky: top/mid/horizon gradient; fog [color, near, far]; key/fill/rim/hemi light; shadeTint for
 * nature materials; ground/foliage/rock palettes; accent = the zone's signature colour; embers = ambient particle colour.
 */
export const ZONE = {
  town: { sky: [0x4aa0f0, 0x9ad4ff, 0xffe8c8], fog: [0xf6dcc0, 70, 220], key: [0xfff0d0, 2.4], fill: [0x9ad0ff, 0.55], rim: [0xffc890, 1.1], hemi: [0xfff4e0, 0x6a5a3a, 1.35], shadeTint: SHADE.foliage,
    grass: [0x58b03a, 0x8ad04a, 0xc8e86a], foliage: [0x1d5a52, 0x4a9e3e, 0xb4dc5a], dirt: 0xc89a62, rock: 0xb8a890, path: 0xd8c4a0, roof: [0xd8452a, 0x2f8cb8, 0xe89a3a], wall: 0xfff1d6, accent: PAL.amber, embers: 0xffb547, exposure: 1.05 },
  greenmoor: { sky: [0x3a9af0, 0x8ad0ff, 0xfff0d0], fog: [0xe8f0d8, 70, 230], key: [0xfff2d8, 2.4], fill: [0x9ad0ff, 0.5], rim: [0xffe0a0, 1.0], hemi: [0xf4fff0, 0x4a6a2a, 1.4], shadeTint: SHADE.foliage,
    grass: [0x4aa83a, 0x7ec840, 0xd0ec70], foliage: [0x2a7a52, 0x58b040, 0xb8e060], dirt: 0xc8945a, rock: 0xa8a8a0, path: 0xd0b080, flowers: [0xff8ab8, 0xfff0a0, 0xffffff, 0xb08aff], accent: 0xff8ab8, embers: 0xfff0a0, exposure: 1.05 },
  duskwood: { sky: [0x1a1a4a, 0x5a3a7a, 0xd87a8a], fog: [0x4a3a6a, 26, 150], key: [0xc8b0ff, 1.5], fill: [0x4ad8c8, 0.6], rim: [0xff9ad8, 1.3], hemi: [0x8a7ad8, 0x1a2a2a, 1.2], shadeTint: 0x8ac8e0,
    grass: [0x2a6a5a, 0x3e8a6a, 0x6ab88a], foliage: [0x1d4a5a, 0x2e7a6a, 0x5ab89a], dirt: 0x5a4a5a, rock: 0x5a5a7a, path: 0x6a5a6a, glow: [0x4affd8, 0xd84aff, 0xffb547], accent: 0x4affd8, embers: 0x8affd8, exposure: 1.1 },
  ashen: { sky: [0x3a1a18, 0x8a3a2a, 0xffa060], fog: [0x8a4a3a, 40, 175], key: [0xffc08a, 2.0], fill: [0xff6a3a, 0.5], rim: [0xffa040, 1.4], hemi: [0xffd0b0, 0x3a1410, 1.2], shadeTint: 0xc0a0c8,
    grass: [0x5a4a3a, 0x7a5a40, 0x9a7a50], foliage: [0x3a2a2a, 0x5a3a2a, 0x8a5a3a], dirt: 0x4a3a34, rock: 0x3a3034, path: 0x6a4a3a, lava: [0xff4a1a, 0xffb040], accent: PAL.ember, embers: 0xff7a2a, exposure: 1.0 },
  frostveil: { sky: [0x4a8ae0, 0xa8d8ff, 0xf0f8ff], fog: [0xe0f0ff, 50, 190], key: [0xfff4e8, 2.3], fill: [0x8ac8ff, 0.7], rim: [0xb8f0ff, 1.2], hemi: [0xf0f8ff, 0x6a8aa8, 1.45], shadeTint: 0xa8c8ff,
    grass: [0xe8f4ff, 0xc8e0f4, 0xffffff], foliage: [0x2a5a6a, 0x3e7a8a, 0x8ac0d0], dirt: 0xb8c8d8, rock: 0x8aa0b8, path: 0xd0dcea, ice: [0x8ae0ff, 0xd8f8ff], accent: 0x8ae6ff, embers: 0xd8f8ff, exposure: 1.0 },
  warfront: { sky: [0x5a5a8a, 0xc88a7a, 0xffc890], fog: [0xd8a888, 55, 185], key: [0xffd8a8, 2.3], fill: [0x8aa8d8, 0.5], rim: [0xffa060, 1.2], hemi: [0xffe8d0, 0x4a3a2a, 1.3], shadeTint: SHADE.warm,
    grass: [0x8a8a3a, 0xaaa048, 0xd0c070], foliage: [0x4a5a2a, 0x7a8a3a, 0xb0b05a], dirt: 0x8a6a4a, rock: 0x8a7a6a, path: 0xa88a60, banners: [0xd8322a, 0x2f6ad8], accent: 0xffa040, embers: 0xffa040, exposure: 1.05 },
  // dungeons: one dominant hue + one contrasting light colour; never a single flat hue
  barrow: { sky: [0x0e1a14, 0x1a2a22, 0x2a3a2e], fog: [0x141c18, 10, 34], key: [0xb8d8c8, 0.75], fill: [0x4ad8a0, 0.35], rim: [0xffb060, 1.3], hemi: [0x9ac8b0, 0x140e0a, 0.75], shadeTint: 0x8ab8c8,
    stone: [0x5a6a5e, 0x7a8a78, 0x9aa890], moss: [0x3a7a3a, 0x6ab04a], accent: 0x6affa0, light: PAL.amber, embers: 0x9affc0, exposure: 1.1 },
  forge: { sky: [0x1a0a08, 0x2a1210, 0x3a1a14], fog: [0x3a1a14, 14, 60], key: [0xffc890, 1.4], fill: [0xff5a2a, 0.6], rim: [0xffb040, 1.3], hemi: [0xffd0b0, 0x2a0a08, 1.15], shadeTint: 0xc8a0c0,
    stone: [0x5a3a34, 0x7a4e40, 0x9a6a50], metal: [0x3a3438, 0x6a6068], accent: PAL.ember, light: 0x4ad8ff, embers: 0xff8a3a, exposure: 1.05 },
  sepulcher: { sky: [0x0a1020, 0x18243a, 0x2a3a58], fog: [0x1a2840, 14, 60], key: [0xd8f0ff, 1.3], fill: [0x6ac8ff, 0.6], rim: [0xb8f0ff, 1.2], hemi: [0xc8e0ff, 0x101420, 1.25], shadeTint: 0xa8c0ff,
    stone: [0x4a5a7a, 0x6a7a9a, 0x9aaac8], ice: [0x8ae0ff, 0xd8f8ff], accent: 0x8ae6ff, light: PAL.amber, embers: 0xc8f0ff, exposure: 1.1 },
  stage: { sky: [0x1a120c, 0x2a1a12, 0x4a2a18], fog: [0x1a120c, 16, 45], key: [0xfff0dc, 2.5], fill: [0x8ac8ff, 0.6], rim: [0xffa860, 1.6], hemi: [0xfff0dc, 0x4a3020, 1.35], shadeTint: SHADE.warm, accent: PAL.amber, embers: 0xffa04a, exposure: 1.05 },
};
ZONE.dungeon = ZONE.barrow; // fallback

// =====================================================================================
// TOON RAMP + MATERIAL FACTORY (warm shadow tint, rim light, metal/hair/gem variants)
// =====================================================================================
/**
 * 4 soft bands (deep shade / shade / half-lit / lit) baked into a 128x1 texture with linear filtering so the band edges
 * are soft (2-3 px on screen) instead of aliased stair steps. kind: 'soft' (characters), 'crisp' (props), 'foliage' (wider light band)
 */
export function toonRamp(kind = 'soft') {
  return once('ramp' + kind, () => {
    const N = 128, d = new Uint8Array(N * 4);
    // painted (v3 default for textured glTF): 2 soft bands only - the albedo carries the painting, light just adds a gentle shade step
    const bands = { painted: [[0, 0.72], [0.44, 1.0]], soft: [[0, 0.42], [0.38, 0.6], [0.49, 0.84], [0.6, 1.0]], crisp: [[0, 0.46], [0.42, 0.68], [0.52, 0.9], [0.62, 1.0]], foliage: [[0, 0.52], [0.36, 0.7], [0.46, 0.88], [0.56, 1.0]] }[kind];
    const edge = kind === 'crisp' ? 0.01 : kind === 'soft' ? 0.04 : kind === 'painted' ? 0.06 : 0.025; // soft: painterly 4-band falloff, not hard cel steps
    for (let i = 0; i < N; i++) {
      const x = i / (N - 1); let v = bands[0][1];
      for (let b = 1; b < bands.length; b++) { const [x0, val] = bands[b]; const t = THREE.MathUtils.smoothstep(x, x0 - edge, x0 + edge); v = v + (val - v) * t; }
      const u = Math.round(v * 255); d.set([u, u, u, 255], i * 4);
    }
    const t = new THREE.DataTexture(d, N, 1); t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; return t;
  });
}

const STYLE_PARS = /* glsl */`
#ifdef USE_GRADIENTMAP
uniform sampler2D gradientMap;
#endif
uniform vec3 uShade;
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
  float dotNL = dot( normal, lightDirection );
  vec2 coord = vec2( dotNL * 0.5 + 0.5, 0.0 );
  #ifdef USE_GRADIENTMAP
  float g = texture2D( gradientMap, coord ).r;
  #else
  float g = mix( 0.6, 1.0, smoothstep( 0.48, 0.52, coord.x ) );
  #endif
  // warm/teal hue shift in the shaded bands; fully lit band stays pure
  return g * mix( uShade, vec3( 1.0 ), smoothstep( 0.62, 1.0, g ) );
}
uniform vec3 uRimColor; uniform vec2 uRim;
#ifdef STYLE_METAL
uniform vec3 uSpecColor; uniform vec3 uMetal;
#endif
#ifdef STYLE_HAIR
uniform vec3 uSheenColor; uniform vec4 uSheen;
#endif
#ifdef STYLE_AO
uniform vec3 uAO;
#endif
#if defined(STYLE_HAIR) || defined(STYLE_AO)
varying vec3 vSPos;
#endif
`;
const STYLE_OUT = /* glsl */`
vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
{
  vec3 V = normalize( vViewPosition );
  float fres = 1.0 - clamp( dot( normal, V ), 0.0, 1.0 );
  // soft-edged rim, stronger on the upper half (light from above-behind)
  float rim = smoothstep( uRim.x, uRim.x + 0.12, fres ) * ( 0.55 + 0.45 * clamp( normal.y + 0.5, 0.0, 1.0 ) );
  outgoingLight += uRimColor * rim * uRim.y * diffuseColor.rgb * 1.4 + uRimColor * rim * uRim.y * 0.12;
  #ifdef STYLE_METAL
  vec3 R = reflect( -V, normal );
  float skyR = smoothstep( -0.08, 0.10, R.y );
  outgoingLight *= mix( uMetal.x, uMetal.y, skyR );              // stylised chrome: dark horizon below, bright sky above
  float sp = smoothstep( uMetal.z, uMetal.z + 0.035, dot( R, normalize( vec3( -0.35, 0.7, 0.62 ) ) ) );
  outgoingLight += uSpecColor * sp;
  #endif
  #ifdef STYLE_AO
  // AO-ish grounding: darken toward the feet / underside in rest-pose object space (y0 -> y1), warm-violet, not grey
  float ao = smoothstep( uAO.x, uAO.y, vSPos.y );
  outgoingLight *= mix( vec3( 1.2, 1.0, 1.3 ) * uAO.z, vec3( 1.0 ), ao );
  #endif
  #ifdef STYLE_HAIR
  // "angel ring": a band fixed to the head at height uSheen.x (object space), zig-zag broken into strands, front-facing only
  float ang = atan( vSPos.x, vSPos.z );
  float zig = ( abs( fract( ang * uSheen.w ) - 0.5 ) - 0.25 ) * uSheen.y * 0.9;
  float hy = vSPos.y - uSheen.x + zig;
  float ring = smoothstep( uSheen.y, uSheen.y * 0.35, abs( hy ) );
  ring *= smoothstep( -0.1, 0.45, normal.z ) * smoothstep( -0.3, 0.2, normal.y );
  outgoingLight += uSheenColor * ring * uSheen.z;
  #endif
}
`;
const STYLE_VERT_HAIR = /* glsl */`#include <begin_vertex>
vSPos = position;`;

/**
 * The Embervale toon material. Cached by its options: identical calls return the same material.
 * opts: { map, shade (hex tint, default SHADE.warm), ramp ('soft'|'crisp'|'foliage'), rim [hex, strength, start=0.55],
 *         emissive, ei, emissiveMap, vertexColors, side, transparent, opacity, alphaTest, flat (flatShading),
 *         metal: {spec, lo, hi, size} (stylised metal), hair: {ringY, width, strength, zig, color} (sheen band),
 *         ao: [y0, y1, min] (grounding darkness from object-space y0 (min) to y1 (none); e.g. [0, 0.9, 0.55] on a 2.3 m hero),
 *         normalMap, normalScale [x,y], aoMap, aoIntensity, alphaMap (glTF textures pass straight through),
 *         fog (default true), depthWrite, patch (fn(shader) run after the style patch) + patchKey (string, REQUIRED with patch:
 *         it keys the cache and the program) }
 */
export function toonMat(color = 0xffffff, opts = {}) {
  const key = 'tm' + color + JSON.stringify(opts, (k, v) => (v && v.isTexture ? v.uuid : typeof v === 'function' ? undefined : v));
  return once(key, () => {
    const m = new THREE.MeshToonMaterial({ color, gradientMap: toonRamp(opts.ramp || 'soft'), map: opts.map || null, vertexColors: !!opts.vertexColors });
    if (opts.normalMap) { m.normalMap = opts.normalMap; if (opts.normalScale) m.normalScale.set(opts.normalScale[0], opts.normalScale[1]); }
    if (opts.aoMap) { m.aoMap = opts.aoMap; m.aoMapIntensity = opts.aoIntensity ?? 1; }
    if (opts.alphaMap) m.alphaMap = opts.alphaMap;
    if (opts.emissive != null || opts.emissiveMap) { m.emissive = C(opts.emissive ?? 0xffffff); m.emissiveIntensity = opts.ei ?? 0.6; if (opts.emissiveMap) m.emissiveMap = opts.emissiveMap; }
    if (opts.side) m.side = opts.side;
    if (opts.transparent || opts.opacity != null) { m.transparent = true; m.opacity = opts.opacity ?? 1; }
    if (opts.alphaTest) m.alphaTest = opts.alphaTest;
    if (opts.depthWrite === false) m.depthWrite = false;
    if (opts.flat) m.flatShading = true;
    if (opts.fog === false) m.fog = false;
    if (opts.polygonOffset) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -8; } // decals: win against the skin even at grazing angles
    const rim = opts.rim === false ? [0, 0, 0.6] : opts.rim || [0xfff0d8, 0.35, 0.55];
    const U = { uShade: { value: C(opts.shade ?? SHADE.warm) }, uRimColor: { value: C(rim[0]) }, uRim: { value: new THREE.Vector2(rim[2] ?? 0.55, rim[1]) } };
    const defs = {};
    if (opts.metal) { const M = opts.metal; defs.STYLE_METAL = ''; U.uSpecColor = { value: C(M.spec ?? 0xffffff) }; U.uMetal = { value: new THREE.Vector3(M.lo ?? 0.55, M.hi ?? 1.3, M.size ?? 0.86) }; }
    if (opts.ao) { defs.STYLE_AO = ''; U.uAO = { value: new THREE.Vector3(...opts.ao) }; }
    if (opts.hair) { const H = opts.hair; defs.STYLE_HAIR = ''; U.uSheenColor = { value: C(H.color ?? lighten(color, 0.65)) }; U.uSheen = { value: new THREE.Vector4(H.ringY ?? 0.2, H.width ?? 0.05, H.strength ?? 0.55, H.zig ?? 2.2) }; }
    m.defines = { ...(m.defines || {}), ...defs };
    m.userData.styleUniforms = U;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.fragmentShader = sh.fragmentShader.replace('#include <gradientmap_pars_fragment>', STYLE_PARS)
        .replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;', STYLE_OUT);
      if (opts.hair || opts.ao) sh.vertexShader = 'varying vec3 vSPos;\n' + sh.vertexShader.replace('#include <begin_vertex>', STYLE_VERT_HAIR);
      opts.patch?.(sh); // extra per-module patch (e.g. world.js occlusion dither); give opts.patchKey too
    };
    m.customProgramCacheKey = () => 'emberToon' + Object.keys(defs).join('') + (opts.patchKey || '');
    return m;
  });
}
/** convenience: set a material's rim at runtime (e.g. hit flash / selection) without recompiling */
export function setRim(m, color, strength) { const U = m.userData.styleUniforms; if (!U) return; if (color != null) U.uRimColor.value.set(color); if (strength != null) U.uRim.value.y = strength; }

// ---- material presets ----------------------------------------------------------------------------
export const skinMat = (tone = PAL.skin) => toonMat(tone, { shade: SHADE.skin, rim: [0xffe0d0, 0.3, 0.6] });
/** hair: base colour + glossy angel-ring band. ringY = height of the ring in the hair mesh's local space (head pivot) */
export const hairMat = (color, ringY = 0.2, opts = {}) => toonMat(color, { map: opts.map, shade: SHADE.hair, rim: [lighten(color, 0.5), 0.45, 0.5], hair: { ringY, width: opts.width ?? 0.045, strength: opts.strength ?? 0.6, zig: opts.zig ?? 2.4, color: opts.sheen ?? lighten(color, 0.7) } });
/** metals that read under toon light: dark horizon line + hard spec spot. kind: gold|steel|silver|bronze|darksteel|tinted(base) */
export function metalMat(kind = 'gold', tint, opts = {}) {
  const K = { gold: [0xf2c040, 0xfff4c0, 0.5, 1.45], steel: [0xc4ccd8, 0xffffff, 0.5, 1.35], silver: [0xe4e8f0, 0xffffff, 0.6, 1.3], bronze: [0xc0823a, 0xffe0a0, 0.5, 1.35], darksteel: [0x5a5868, 0xd8d8ff, 0.55, 1.5] }[kind] || [tint ?? 0xc4ccd8, 0xffffff, 0.55, 1.35];
  const col = tint != null && kind !== 'tinted' ? mix(K[0], tint, 0.35) : tint ?? K[0];
  const spec = kind === 'tinted' ? mix(col, 0xfff4e0, 0.55) : K[1]; // painted plate: tinted, smaller glint so colour reads (not candy)
  return toonMat(col, { map: opts.map, shade: SHADE.metal, ramp: 'crisp', rim: [K[1], 0.35, 0.55], metal: { spec, lo: kind === 'tinted' ? 0.62 : K[2], hi: kind === 'tinted' ? 1.22 : K[3], size: opts.size ?? (kind === 'tinted' ? 0.94 : 0.88) }, emissive: opts.emissive, ei: opts.ei, emissiveMap: opts.emissiveMap });
}
/** faceted glowing gem (use OctahedronGeometry / IcosahedronGeometry detail 0). Feeds bloom on High, reads by itself on Low. */
export const gemMat = (color = PAL.ember, glow = 0.8) => toonMat(lighten(color, 0.15), { flat: true, ramp: 'crisp', shade: 0x8a6aff, emissive: color, ei: glow, rim: [0xffffff, 0.8, 0.45], metal: { spec: 0xffffff, lo: 0.75, hi: 1.25, size: 0.8 } });
/** cloth / leather / wood presets */
export const clothMat = (color, map, opts = {}) => toonMat(color, { map, shade: SHADE.warm, side: opts.side, rim: opts.rim });
export const foliageMat = (opts = {}) => toonMat(0xffffff, { vertexColors: true, ramp: 'foliage', shade: opts.shade ?? SHADE.foliage, rim: [opts.rim ?? 0xfff0a0, 0.35, 0.5], side: opts.side });
export const stoneMat = (color, map) => toonMat(color, { map, shade: SHADE.stone, ramp: 'crisp', rim: [0xffffff, 0.15, 0.6] });
/** vertex-coloured shared materials: bake many plain-coloured parts (skin, leather, plain cloth / steel, gold, tinted plate)
 *  into ONE draw call per limb. Put the colour in the geometry's color attribute (see js/artlab/kit.js flags.color). */
export const vcToon = (shadeTint = SHADE.warm, ao = null) => toonMat(0xffffff, { vertexColors: true, shade: shadeTint, ao: ao || undefined });
export const vcMetal = (ao = null) => toonMat(0xffffff, { vertexColors: true, shade: SHADE.metal, ramp: 'crisp', rim: [0xfff4d0, 0.4, 0.55], metal: { spec: 0xfffaf0, lo: 0.42, hi: 1.42, size: 0.88 }, ao: ao || undefined });
/** standard grounding AO for a 2.3 m humanoid (pass as opts.ao) */
export const AO_HERO = [0.0, 0.95, 0.6];
/** lantern/candle: emissive, never shaded dark; ei is scaled at night via setNightGlow-like code */
export const lanternMat = (color = PAL.amber, ei = 1.1) => toonMat(mix(color, 0xff5a1a, 0.15), { emissive: color, ei: ei * 0.6, rim: false, shade: 0xffffff }); // saturated: NeutralToneMapping bleaches bright emissives

// =====================================================================================
// OUTLINES (inverted hull) - consistent widths, fog-aware, distance-adaptive
// =====================================================================================
/** world-space widths at the reference distance (8 m). They shrink less than geometry with distance (see clamp). */
export const OUTLINE = { hero: 0.016, npc: 0.016, face: 0.009, gear: 0.012, weapon: 0.010, monster: 0.02, boss: 0.028, prop: 0.02, building: 0.035, tree: 0.03 };
/** ink: warm dark brown, never pure black. Optional tint pulls the line toward the material colour (anime "colour line"). */
export function outlineMat(width = OUTLINE.hero, color = PAL.ink) {
  return once('ol' + width + '_' + color, () => new THREE.ShaderMaterial({
    side: THREE.BackSide, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uW: { value: width }, uCol: { value: C(color) } }]),
    vertexShader: `uniform float uW;
      #include <common>
      #include <skinning_pars_vertex>
      #include <fog_pars_vertex>
      void main(){
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
        vec3 n = normalize(normalMatrix * objectNormal);
        float d = -mvPosition.z;
        mvPosition.xyz += n * uW * clamp(d / 8.0, 0.3, 2.2); // ~constant pixel width between 2.4 m and 17.6 m (thin on close-ups/portraits)
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform vec3 uCol;
      #include <common>
      #include <fog_pars_fragment>
      void main(){ gl_FragColor = vec4(uCol, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }));
}
/**
 * Add an outline hull to every opaque mesh under root (skips tiny parts, transparent/emissive-only parts and
 * meshes flagged userData.noOutline). Hulls are pushed into root.userData.lod.detail so the game's LOD hides them far away.
 * opts: { width, color, minRadius }
 */
const NO_INK = new THREE.MeshBasicMaterial({ visible: false });
export function addOutline(root, opts = {}) {
  const width = opts.width ?? OUTLINE.hero, color = opts.color ?? PAL.ink, minR = opts.minRadius ?? 0.06;
  const lod = (root.userData.lod ||= { detail: [] }); lod.detail ||= [];
  const list = [];
  root.traverse((o) => { if (o.isMesh && !o.userData.noOutline && !o.userData.isOutline && (Array.isArray(o.material) || !o.material.transparent) && o.geometry.attributes.normal) { o.geometry.computeBoundingSphere(); if (o.geometry.boundingSphere.radius > minR) list.push(o); } });
  for (const o of list) {
    let om = outlineMat(o.userData.outlineW ?? width, o.userData.outlineC ?? color);
    // multi-material (joined) meshes: per-group hull material; face decals, glows, gems and transparent groups get no ink
    if (Array.isArray(o.material)) om = o.material.map((m) => (m.transparent || m.userData.noOutline ? NO_INK : om));
    let h;
    if (o.isSkinnedMesh) { h = new THREE.SkinnedMesh(o.geometry, om); h.position.copy(o.position); h.quaternion.copy(o.quaternion); h.scale.copy(o.scale); o.parent.add(h); h.bind(o.skeleton, o.bindMatrix); }
    else { h = new THREE.Mesh(o.userData.hullGeo || o.geometry, om); h.matrixAutoUpdate = false; o.add(h); }
    h.userData.isOutline = h.userData.noOutline = true; h.castShadow = false; h.raycast = () => {}; h.frustumCulled = o.frustumCulled;
    lod.detail.push(h);
  }
  return root;
}

// =====================================================================================
// FACES & EYES
// =====================================================================================
/**
 * Face decal geometry: a slice of a sphere slightly above the head surface. Matches faceTex's layout.
 * R = head radius. Canvas left = viewer's left. Returns cached BufferGeometry.
 */
export const FACE_ARC = { L: 1.9, th0: 0.40 * Math.PI, thL: 0.38 * Math.PI };
export const faceGeo = (R, sy = 1) => once('fg' + R + sy, () => { const g = new THREE.SphereGeometry(R * 1.012, 22, 14, Math.PI / 2 - FACE_ARC.L / 2, FACE_ARC.L, FACE_ARC.th0, FACE_ARC.thL); g.scale(1, sy, 1); return g; });
/**
 * Anime face atlas, 4 rows: 0 open, 1 blink, 2 happy (^ ^), 3 angry/attack. 384x256 per row (one texture per look, cached).
 * opts: { iris, iris2 (lower gradient colour), brow, lash, fem (true), eye: 'round'|'sharp'|'soft'|'sleepy', mouth: 'smile'|'cat'|'flat'|'open',
 *         blush (0..1), skin (only used for lid shading), freckles }
 */
export const FACE_ROWS = 4;
export function faceTex(o = {}) {
  const iris = o.iris ?? 0x3aa8ff, iris2 = o.iris2 ?? lighten(mix(iris, 0xffe08a, 0.25), 0.45), brow = o.brow ?? 0x5a3020, lash = o.lash ?? 0x2a1418;
  const fem = o.fem !== false, eye = o.eye || 'round', mouth = o.mouth || 'smile', blush = o.blush ?? 0.45, adult = o.adult !== false;
  const key = 'face' + [iris, iris2, brow, lash, fem, eye, mouth, blush, !!o.freckles, adult].join();
  // adult (default, anime-realistic): eyes ~0.6x the chibi height, set on the head's mid-line, defined nose and lips
  const EY = adult ? 100 : 110, BY = adult ? 66 : 40, NY = adult ? 148 : 158, MY = adult ? 186 : 192, EX = adult ? 60 : 64;
  return once(key, () => {
    const W = 384, H = 256, cv = document.createElement('canvas'); cv.width = W; cv.height = H * FACE_ROWS; const x = cv.getContext('2d');
    x.lineCap = 'round'; x.lineJoin = 'round';
    for (let row = 0; row < FACE_ROWS; row++) {
      x.save(); x.translate(0, row * H);
      const blink = row === 1, happy = row === 2, angry = row === 3;
      // blush: soft oval + 3 tiny diagonal hatch strokes (Embervale signature uses warm coral, not pink-magenta)
      if (blush > 0) for (const s of [-1, 1]) {
        const bx = W / 2 + s * 92, by = adult ? 140 : 150, g = x.createRadialGradient(bx, by, 0, bx, by, 34);
        g.addColorStop(0, `rgba(255,120,110,${0.55 * blush})`); g.addColorStop(1, 'rgba(255,120,110,0)');
        x.fillStyle = g; x.beginPath(); x.ellipse(bx, by, 36, 17, 0, 0, 7); x.fill();
        x.strokeStyle = `rgba(232,90,90,${0.6 * blush})`; x.lineWidth = 2.2;
        for (let i = -1; i <= 1; i++) { x.beginPath(); x.moveTo(bx + i * 8 + 4, by - 5); x.lineTo(bx + i * 8 - 2, by + 5); x.stroke(); }
      }
      if (o.freckles) { x.fillStyle = 'rgba(170,90,60,0.5)'; const r = rng(7); for (let i = 0; i < 10; i++) { x.beginPath(); x.arc(W / 2 + (r() < 0.5 ? -1 : 1) * (70 + r() * 40), 140 + r() * 16, 1.6, 0, 7); x.fill(); } }
      // nose: a single tiny highlight-side shadow tick
      x.strokeStyle = 'rgba(190,100,80,0.7)'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(W / 2 + 4, NY - (adult ? 14 : 0)); x.quadraticCurveTo(W / 2 + 6, NY + 2, W / 2 - 2, NY + 6); x.stroke();
      if (adult) { x.fillStyle = 'rgba(255,255,255,0.35)'; x.beginPath(); x.ellipse(W / 2 - 3, NY - 8, 2, 7, 0, 0, 7); x.fill(); }
      // mouth
      const mx = W / 2, my = MY; x.strokeStyle = '#6a2a24'; x.lineWidth = 3.2;
      if (happy || mouth === 'open') { x.fillStyle = '#9a3a36'; x.beginPath(); x.moveTo(mx - 15, my - 3); x.quadraticCurveTo(mx, my + 1, mx + 15, my - 3); x.quadraticCurveTo(mx + 9, my + 17, mx, my + 17); x.quadraticCurveTo(mx - 9, my + 17, mx - 15, my - 3); x.fill(); x.stroke(); x.fillStyle = '#ff8a8a'; x.beginPath(); x.ellipse(mx, my + 11, 7, 4, 0, 0, 7); x.fill(); }
      else if (angry) { x.fillStyle = '#9a3a36'; x.beginPath(); x.moveTo(mx - 16, my - 2); x.lineTo(mx + 16, my - 2); x.quadraticCurveTo(mx + 11, my + 14, mx, my + 14); x.quadraticCurveTo(mx - 11, my + 14, mx - 16, my - 2); x.fill(); x.stroke(); x.fillStyle = '#fff'; x.fillRect(mx - 12, my - 1, 24, 4); }
      else if (mouth === 'smirk') { x.beginPath(); x.moveTo(mx - 12, my - 1); x.quadraticCurveTo(mx - 1, my + 6, mx + 12, my - 6); x.stroke(); x.lineWidth = 2; x.beginPath(); x.moveTo(mx + 12, my - 6); x.lineTo(mx + 15, my - 8); x.stroke(); x.strokeStyle = 'rgba(150,70,60,0.45)'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(mx - 5, my + 9); x.quadraticCurveTo(mx + 1, my + 11, mx + 6, my + 8); x.stroke(); }
      else if (mouth === 'cat') { x.beginPath(); x.moveTo(mx - 13, my - 2); x.quadraticCurveTo(mx - 6, my + 7, mx, my); x.quadraticCurveTo(mx + 6, my + 7, mx + 13, my - 2); x.stroke(); }
      else if (mouth === 'flat') { x.beginPath(); x.moveTo(mx - 9, my + 2); x.lineTo(mx + 10, my); x.stroke(); }
      else { x.beginPath(); x.moveTo(mx - 11, my - 2); x.quadraticCurveTo(mx, my + 8, mx + 11, my - 2); x.stroke(); }
      if (adult && !happy && !angry && fem) { x.fillStyle = 'rgba(230,100,110,0.55)'; x.beginPath(); x.moveTo(mx - 9, my + 3); x.quadraticCurveTo(mx, my + 11, mx + 9, my + 3); x.quadraticCurveTo(mx, my + 6, mx - 9, my + 3); x.fill(); x.fillStyle = 'rgba(255,255,255,0.5)'; x.beginPath(); x.ellipse(mx + 2, my + 6, 2.5, 1.2, 0, 0, 7); x.fill(); }
      if (adult && !fem && !happy && !angry) { x.strokeStyle = 'rgba(150,80,60,0.35)'; x.lineWidth = 2; x.beginPath(); x.moveTo(mx - 6, my + 10); x.quadraticCurveTo(mx, my + 12, mx + 6, my + 10); x.stroke(); } // lower-lip shadow
      // brows: thin, high, soft taper (thicker & straighter for masculine faces)
      for (const s of [-1, 1]) {
        const bx = W / 2 + s * (EX + 2), by = BY + (angry ? 10 : 0);
        x.strokeStyle = css(brow); x.lineWidth = fem ? (adult ? 5 : 4) : (adult ? 8 : 6.5); x.beginPath();
        if (angry) { x.moveTo(bx - s * 26, by + 14); x.lineTo(bx + s * 26, by - 6); }
        else if (eye === 'soft' || eye === 'sleepy') { x.moveTo(bx - s * 24, by + 2); x.quadraticCurveTo(bx, by - 5, bx + s * 28, by + 6); }
        else { x.moveTo(bx - s * 24, by + 4); x.quadraticCurveTo(bx + s * 2, by - 6, bx + s * 28, by); }
        x.stroke();
      }
      // eyes
      for (const s of [-1, 1]) drawEye(x, W / 2 + s * EX, EY, s, { iris, iris2, lash, fem, eye, blink, happy, angry, adult });
      x.restore();
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    t.repeat.set(1, 1 / FACE_ROWS); t.offset.set(0, 1 - 1 / FACE_ROWS); // row 0
    return t;
  });
}
/** select an expression row on a face texture (shared textures: clone() the texture per character if rows differ per character) */
export function setFaceRow(tex, row) { tex.offset.y = 1 - (row + 1) / FACE_ROWS; }
function drawEye(x, cx, cy, s, o) {
  const sharp = o.eye === 'sharp', soft = o.eye === 'soft', sleepy = o.eye === 'sleepy';
  const hw = (o.fem ? 34 : 32) * (o.adult ? 1.0 : 1), hh = (sharp ? 36 : sleepy ? 30 : 42) * (o.angry ? 0.75 : 1) * (o.adult ? 0.78 : 1);
  if (o.blink || o.happy) { // closed: o.happy = upturned ^ arc, blink = soft downward lash arc
    x.strokeStyle = css(o.lash); x.lineWidth = 6;
    x.beginPath(); if (o.happy) { x.moveTo(cx - hw, cy + 12); x.quadraticCurveTo(cx, cy - 22, cx + hw, cy + 12); } else { x.moveTo(cx - hw, cy + 4); x.quadraticCurveTo(cx, cy + 20, cx + hw, cy + 4); }
    x.stroke(); if (o.fem && !o.happy) { x.lineWidth = 3; x.beginPath(); x.moveTo(cx + s * hw, cy + 4); x.lineTo(cx + s * (hw + 9), cy - 3); x.stroke(); }
    return;
  }
  const top = cy - hh, bot = cy + hh * 0.85;
  const inner = [cx - s * hw, cy + (sharp ? 4 : 8)], outer = [cx + s * hw, cy + (soft || sleepy ? 12 : sharp ? -12 : -2)];
  const shape = () => { x.beginPath(); x.moveTo(...inner); x.bezierCurveTo(inner[0], top + (sharp ? 16 : 2), outer[0], top + (sharp ? 4 : 0), ...outer); x.bezierCurveTo(outer[0] + s * 2, bot, inner[0], bot + 4, ...inner); x.closePath(); };
  x.save(); shape(); x.clip();
  x.fillStyle = '#ffffff'; x.fillRect(cx - 50, top - 10, 100, hh * 2 + 20);
  x.fillStyle = 'rgba(110,120,180,0.32)'; x.fillRect(cx - 50, top - 10, 100, hh * 0.5); // upper-lid shadow on the sclera
  // iris: big, tall oval; 3-stop vertical gradient dark->colour->bright lower glow
  const ir = (sharp ? 22 : 25) * (o.adult ? 0.9 : 1), iry = hh * (sleepy ? 0.95 : o.adult ? 1.0 : 0.86), ix = cx + s * 2, iy = cy + (o.adult ? 3 : 6);
  const g = x.createLinearGradient(0, iy - iry, 0, iy + iry);
  g.addColorStop(0, css(o.iris, 0.3)); g.addColorStop(0.42, css(o.iris)); g.addColorStop(0.8, css(o.iris2)); g.addColorStop(1, css(lighten(o.iris2, 0.4)));
  x.fillStyle = g; x.beginPath(); x.ellipse(ix, iy, ir, iry, 0, 0, 7); x.fill();
  x.strokeStyle = css(o.iris, 0.32); x.lineWidth = 2.5; x.stroke();
  // radial iris streaks
  x.strokeStyle = rgba(lighten(o.iris, 0.4), 0.35); x.lineWidth = 1.4;
  for (let i = 0; i < 9; i++) { const a = Math.PI * (0.15 + i * 0.09); x.beginPath(); x.moveTo(ix + Math.cos(a) * ir * 0.42, iy + Math.sin(a) * iry * 0.42); x.lineTo(ix + Math.cos(a) * ir * 0.9, iy + Math.sin(a) * iry * 0.9); x.stroke(); }
  // pupil
  x.fillStyle = css(o.iris, 0.15); x.beginPath(); x.ellipse(ix, iy - 2, ir * 0.42, iry * 0.48, 0, 0, 7); x.fill();
  // catchlights: big soft oval upper-left (both eyes same side = consistent light), small dot lower-right, sparkle
  const cs = o.adult ? 0.7 : 1;
  x.fillStyle = '#ffffff'; x.beginPath(); x.ellipse(ix - 9 * cs, iy - iry * 0.42, 9 * cs, 12 * cs, -0.35, 0, 7); x.fill();
  x.beginPath(); x.arc(ix + 10 * cs, iy + iry * 0.38, 4.5 * cs, 0, 7); x.fill();
  if (o.adult) { x.strokeStyle = rgba(0x2a1418, 0.35); x.lineWidth = 2; x.beginPath(); x.moveTo(inner[0], top - 6); x.quadraticCurveTo(cx, top - 14, outer[0], outer[1] - 12); x.stroke(); } // double-lid crease
  x.fillStyle = 'rgba(255,255,255,0.7)'; x.beginPath(); x.arc(ix - 13, iy + iry * 0.55, 2.4, 0, 7); x.fill();
  x.restore();
  // lash line: thick, tapered, winged at the outer corner
  x.fillStyle = css(o.lash); x.beginPath(); x.moveTo(inner[0], inner[1] + 3);
  x.bezierCurveTo(inner[0], top + (sharp ? 12 : -2), outer[0], top + (sharp ? 0 : -4), outer[0] + s * (o.fem ? 9 : 3), outer[1] - (o.fem ? 9 : 3));
  x.lineTo(outer[0] + s * 1, outer[1] + 4);
  x.bezierCurveTo(outer[0] - s * 6, top + (sharp ? 10 : 7), inner[0] + s * 6, top + (sharp ? 18 : 8), inner[0] + s * 1, inner[1] + 4); x.fill();
  if (o.fem) { x.strokeStyle = css(o.lash); x.lineWidth = 3; x.beginPath(); x.moveTo(outer[0] + s * 4, outer[1] - 6); x.lineTo(outer[0] + s * 13, outer[1] - 14); x.stroke(); x.beginPath(); x.moveTo(outer[0] - s * 6, top + 2); x.lineTo(outer[0] + s * 2, top - 9); x.stroke(); x.beginPath(); x.moveTo(outer[0] + s * 8, outer[1] + 2); x.lineTo(outer[0] + s * 16, outer[1] - 2); x.stroke(); }
  if (o.adult) { x.strokeStyle = css(o.lash); x.lineWidth = 4.5; x.beginPath(); x.moveTo(inner[0] + s * 4, top + 6); x.quadraticCurveTo(cx, top - 6, outer[0], outer[1] - 6); x.stroke(); }
  // lower lash: short soft stroke at the outer half
  x.strokeStyle = 'rgba(60,30,34,0.75)'; x.lineWidth = 2.2; x.beginPath(); x.moveTo(outer[0] - s * 2, bot - 12); x.quadraticCurveTo(cx + s * 8, bot + 1, cx - s * 6, bot - 1); x.stroke();
}
/** face decal material: toon-lit (blush/mouth go into shade with the head) but eyes keep a floor of brightness via emissiveMap */
export const faceMat = (tex) => once('fm' + tex.uuid, () => { const m = toonMat(0xffffff, { map: tex, emissiveMap: tex, emissive: 0xffffff, ei: 0.32, shade: SHADE.skin, transparent: true, depthWrite: false, polygonOffset: true, rim: false }); return m; });
/** single eye texture (128x128) for builders that place eyes as separate quads (monsters, mascots) */
export function eyeTex(iris = 0x3aa8ff, o = {}) {
  return once('eye' + iris + JSON.stringify(o), () => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d');
    drawEye(x, 64, 66, 1, { iris, iris2: o.iris2 ?? lighten(mix(iris, 0xffe08a, 0.25), 0.45), lash: o.lash ?? 0x2a1418, fem: o.fem !== false, eye: o.eye || 'round' });
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  });
}
export const eyeMat = (iris, o) => once('em' + iris + JSON.stringify(o || {}), () => new THREE.MeshBasicMaterial({ map: eyeTex(iris, o), transparent: true, depthWrite: false }));

// =====================================================================================
// PAINTED TEXTURES (fabric patterns, leather, plate, wood) - 128/256 px, cached
// =====================================================================================
function canvasTex(key, w, h, fn, repeat = true) {
  return once('tx' + key, () => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d'); fn(x, w, h);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  });
}
/**
 * Fabric generator. Pattern goes across u (around a lathe) and v (down the garment). Top of the canvas = v=1 (top of lathe).
 * opts: { base, trim, accent, pattern: 'plain'|'damask'|'check'|'stripe'|'diamond'|'quilt'|'scales'|'hide'|'leather'|'ember',
 *         hem (0..0.3 fraction at the bottom with a trim band), hemTier (0..3 band ornament), collar (0..0.2 band at top),
 *         gem (hex: gems on tier>=2 bands), size (128|256), seed }
 */
export function fabricTex(o = {}) {
  const base = o.base ?? 0xc8322a, trim = o.trim ?? PAL.gold, acc = o.accent ?? lighten(base, 0.25), P = o.pattern || 'plain';
  const N = o.size || 256, hem = o.hem ?? 0, col = o.collar ?? 0, tier = o.hemTier ?? 1;
  return canvasTex('fab' + JSON.stringify(o), N, N, (x, w, h) => {
    const r = rng((o.seed ?? 3) + 11);
    // base with soft vertical value gradient (lighter at the top: sun-bleached, reads as form)
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(base, 1.08)); g.addColorStop(1, css(base, 0.9)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.save();
    switch (P) {
      case 'damask': { x.fillStyle = rgba(acc, 0.5); for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const cx = (i + (j % 2) * 0.5) * w / 4, cy = j * h / 4 + h / 8; x.beginPath(); for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; x.ellipse(cx + Math.cos(a) * 9, cy + Math.sin(a) * 9, 9, 4, a, 0, 7); } x.fill(); x.beginPath(); x.arc(cx, cy, 3, 0, 7); x.fill(); } break; }
      case 'check': { x.fillStyle = rgba(darken(base, 0.6), 0.35); for (let i = 0; i < 8; i += 2) { x.fillRect(i * w / 8, 0, w / 8, h); x.fillRect(0, i * h / 8, w, h / 8); } x.strokeStyle = rgba(acc, 0.5); x.lineWidth = 1.5; for (let i = 0; i < 8; i++) { x.beginPath(); x.moveTo(i * w / 8 + w / 16, 0); x.lineTo(i * w / 8 + w / 16, h); x.stroke(); } break; }
      case 'stripe': { for (let i = 0; i < 8; i += 2) { x.fillStyle = css(acc); x.fillRect(i * w / 8, 0, w / 8, h); } x.fillStyle = rgba(trim, 0.8); for (let i = 0; i < 8; i++) x.fillRect(i * w / 8 - 1, 0, 2, h); break; }
      case 'diamond': { x.strokeStyle = rgba(acc, 0.7); x.lineWidth = 2; for (let i = -8; i < 16; i++) { x.beginPath(); x.moveTo(i * w / 8, 0); x.lineTo(i * w / 8 + h, h); x.stroke(); x.beginPath(); x.moveTo(i * w / 8, h); x.lineTo(i * w / 8 + h, 0); x.stroke(); } x.fillStyle = rgba(trim, 0.85); for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { x.beginPath(); x.arc(i * w / 8 + ((j % 2) ? w / 16 : 0), j * h / 8, 2.2, 0, 7); x.fill(); } break; }
      case 'quilt': { x.strokeStyle = rgba(darken(base, 0.55), 0.6); x.lineWidth = 2; x.setLineDash([5, 4]); for (let i = -8; i < 16; i++) { x.beginPath(); x.moveTo(i * w / 6, 0); x.lineTo(i * w / 6 + h, h); x.stroke(); x.beginPath(); x.moveTo(i * w / 6, h); x.lineTo(i * w / 6 + h, 0); x.stroke(); } x.setLineDash([]); break; }
      case 'scales': { for (let j = 0; j < 10; j++) for (let i = 0; i <= 8; i++) { const cx = (i + (j % 2) * 0.5) * w / 8, cy = j * h / 10; const sg = x.createLinearGradient(0, cy, 0, cy + h / 10); sg.addColorStop(0, css(base, 1.2)); sg.addColorStop(1, css(base, 0.75)); x.fillStyle = sg; x.beginPath(); x.arc(cx, cy, w / 16, 0, Math.PI); x.fill(); x.strokeStyle = css(base, 0.55); x.lineWidth = 1.5; x.stroke(); } break; }
      case 'hide': case 'leather': {
        for (let i = 0; i < 40; i++) { x.fillStyle = r() < 0.5 ? rgba(base, 0.25, 0.75) : rgba(base, 0.2, 1.25); x.beginPath(); x.ellipse(r() * w, r() * h, 6 + r() * 16, 3 + r() * 8, r() * 3, 0, 7); x.fill(); }
        if (P === 'hide') { x.strokeStyle = rgba(0xfff0d0, 0.55); x.lineWidth = 2; x.setLineDash([6, 5]); for (const yy of [0.3, 0.62]) { x.beginPath(); x.moveTo(0, yy * h); x.bezierCurveTo(w * 0.3, yy * h + 8, w * 0.6, yy * h - 8, w, yy * h); x.stroke(); } x.setLineDash([]); }
        break;
      }
      case 'ember': { // Embervale motif: rising ember flecks + flame swirls
        for (let i = 0; i < 26; i++) { const cx = r() * w, cy = r() * h, s = 2 + r() * 4; x.fillStyle = rgba(acc, 0.65); x.beginPath(); x.moveTo(cx, cy - s * 2); x.quadraticCurveTo(cx + s, cy, cx, cy + s); x.quadraticCurveTo(cx - s, cy, cx, cy - s * 2); x.fill(); }
        x.strokeStyle = rgba(trim, 0.45); x.lineWidth = 2; for (let i = 0; i < 4; i++) { const cx = (i + 0.5) * w / 4; x.beginPath(); x.moveTo(cx, h); x.bezierCurveTo(cx - 14, h * 0.7, cx + 14, h * 0.5, cx, h * 0.3); x.stroke(); }
        break;
      }
      default: { for (let i = 0; i < 24; i++) { x.strokeStyle = r() < 0.5 ? rgba(base, 0.12, 0.7) : rgba(base, 0.12, 1.3); x.lineWidth = 1; const sx = r() * w; x.beginPath(); x.moveTo(sx, 0); x.lineTo(sx + (r() - 0.5) * 8, h); x.stroke(); } }
    }
    x.restore();
    // painted fold shading: soft vertical light/shadow pairs (cheap substitute for cloth geometry)
    if (o.folds !== false) for (let i = 0; i < 6; i++) { const fx = (i + 0.5) * w / 6 + (r() - 0.5) * 10, fg = x.createLinearGradient(fx - 12, 0, fx + 12, 0); fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(0.5, 'rgba(60,20,30,0.14)'); fg.addColorStop(0.62, 'rgba(255,240,220,0.12)'); fg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = fg; x.fillRect(fx - 12, h * 0.35, 24, h * 0.65); }
    if (o.worn) { const r2 = rng(19); const wg = x.createLinearGradient(0, h * 0.75, 0, h); wg.addColorStop(0, 'rgba(40,20,20,0)'); wg.addColorStop(1, `rgba(40,20,20,${0.35 * o.worn})`); x.fillStyle = wg; x.fillRect(0, h * 0.75, w, h * 0.25); for (let i = 0; i < 30 * o.worn; i++) { x.fillStyle = rgba(0x2a1810, 0.15); x.beginPath(); x.arc(r2() * w, r2() * h, 1 + r2() * 3, 0, 7); x.fill(); } }
    if (col > 0) trimBand(x, w, 0, col * h, trim, tier, o.gem);
    if (hem > 0) trimBand(x, w, h - hem * h, hem * h, trim, tier, o.gem);
  });
}
/** ornament band painter (also usable on your own canvases): tier 0 stitched line, 1 plain metal band, 2 scrollwork, 3 scrollwork + gems */
export function trimBand(x, w, y, h, trim = PAL.gold, tier = 1, gem = PAL.ember) {
  if (tier <= 0) { x.strokeStyle = rgba(0xfff0d0, 0.6); x.lineWidth = 2; x.setLineDash([6, 5]); x.beginPath(); x.moveTo(0, y + h * 0.5); x.lineTo(w, y + h * 0.5); x.stroke(); x.setLineDash([]); return; }
  const g = x.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, css(trim, 1.3)); g.addColorStop(0.45, css(trim)); g.addColorStop(1, css(trim, 0.6));
  x.fillStyle = g; x.fillRect(0, y, w, h);
  x.fillStyle = css(trim, 0.42); x.fillRect(0, y, w, Math.max(1.5, h * 0.09)); x.fillRect(0, y + h - Math.max(1.5, h * 0.09), w, Math.max(1.5, h * 0.09));
  if (tier >= 2) {
    const n = Math.max(4, Math.round(w / (h * 1.5))), cy = y + h / 2;
    x.strokeStyle = css(trim, 0.5); x.lineWidth = Math.max(1.5, h * 0.08);
    for (let i = 0; i < n; i++) { const cx = (i + 0.5) * w / n, rr = h * 0.3; x.beginPath(); x.arc(cx - rr, cy, rr, -Math.PI / 2, Math.PI / 2); x.stroke(); x.beginPath(); x.arc(cx + rr, cy, rr, Math.PI / 2, Math.PI * 1.5); x.stroke(); }
    if (tier >= 3) for (let i = 0; i < n; i += 2) { const cx = (i + 0.5) * w / n, gg = x.createRadialGradient(cx - 1, cy - 2, 0, cx, cy, h * 0.28); gg.addColorStop(0, '#fff'); gg.addColorStop(0.35, css(gem, 1.2)); gg.addColorStop(1, css(gem, 0.55)); x.fillStyle = gg; x.beginPath(); x.moveTo(cx, cy - h * 0.3); x.lineTo(cx + h * 0.22, cy); x.lineTo(cx, cy + h * 0.3); x.lineTo(cx - h * 0.22, cy); x.closePath(); x.fill(); }
  }
}
/** painted plate: vertical gradient + bright top edge bevel + rivets + optional engraved filigree (tier>=2) */
export function plateTex(o = {}) {
  const base = o.base ?? 0xc8322a, trim = o.trim ?? PAL.gold, tier = o.tier ?? 1;
  return canvasTex('plate' + JSON.stringify(o), 128, 128, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, css(base, 1.25)); g.addColorStop(0.5, css(base)); g.addColorStop(1, css(base, 0.78)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = rgba(0xffffff, 0.35); x.fillRect(0, 0, w, 4);
    if (tier >= 1) { x.fillStyle = css(trim); for (let i = 0; i < 4; i++) { x.beginPath(); x.arc((i + 0.5) * w / 4, h - 10, 3.2, 0, 7); x.fill(); } }
    if (o.wear) { // Diablo heft: scratches, dents, darkened recesses and a bright worn top edge
      const r = rng(7 + tier); x.fillStyle = rgba(0x1a1018, 0.28 * o.wear); x.fillRect(0, h - 14, w, 14);
      for (let i = 0; i < 18 * o.wear; i++) { const sx = r() * w, sy = r() * h; x.strokeStyle = r() < 0.5 ? rgba(0xffffff, 0.35) : rgba(0x1a1018, 0.35); x.lineWidth = 1; x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + (r() - 0.5) * 18, sy + (r() - 0.5) * 6); x.stroke(); }
      for (let i = 0; i < 5 * o.wear; i++) { const g2 = x.createRadialGradient(r() * w, r() * h, 0, 0, 0, 0); void g2; x.fillStyle = rgba(0x1a1018, 0.18); x.beginPath(); x.arc(r() * w, r() * h, 3 + r() * 5, 0, 7); x.fill(); }
    }
    if (tier >= 2) { x.strokeStyle = rgba(trim, 0.75); x.lineWidth = 2.5; for (let i = 0; i < 2; i++) { const cx = (i + 0.5) * w / 2; x.beginPath(); x.moveTo(cx, h * 0.85); x.bezierCurveTo(cx - 24, h * 0.6, cx + 22, h * 0.45, cx, h * 0.2); x.stroke(); x.beginPath(); x.arc(cx - 8, h * 0.62, 7, 0, 5); x.stroke(); x.beginPath(); x.arc(cx + 8, h * 0.42, 6, 3, 8); x.stroke(); } }
  });
}
/** wood: warm planks with grain, for props */
export function woodTex(base = 0x9a6a40, planks = 4) {
  return canvasTex('wood' + base + '_' + planks, 128, 128, (x, w, h) => {
    const r = rng(base % 97 + planks);
    for (let i = 0; i < planks; i++) { const y0 = i * h / planks; x.fillStyle = css(base, 0.9 + r() * 0.22); x.fillRect(0, y0, w, h / planks); x.strokeStyle = rgba(base, 0.4, 0.6); x.lineWidth = 1; for (let k = 0; k < 4; k++) { const yy = y0 + 4 + r() * (h / planks - 8); x.beginPath(); x.moveTo(0, yy); x.bezierCurveTo(w * 0.3, yy + 3, w * 0.7, yy - 3, w, yy); x.stroke(); } x.fillStyle = rgba(base, 0.9, 0.45); x.fillRect(0, y0, w, 2); x.fillStyle = rgba(0xffffff, 0.15); x.fillRect(0, y0 + 2, w, 2); }
  });
}
/** soft round glow sprite texture (additive halos for lanterns, gems, spells) */
export const glowTex = () => canvasTex('glow', 64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.65)'); g.addColorStop(0.5, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }, false);
export const glowMat = (color = PAL.amber, opacity = 0.75) => once('gm' + color + opacity, () => new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
/** halo sprite: fake bloom that works on Low/Medium quality too (1 draw call each; prefer glowPoints for many) */
export function halo(color = PAL.amber, size = 1, opacity = 0.75) { const s = new THREE.Sprite(glowMat(color, opacity)); s.scale.setScalar(size); s.userData.noOutline = true; return s; }

// =====================================================================================
// SKY, FOG, LIGHTING RIG, POST
// =====================================================================================
/** gradient sky dome (3 stops + warm sun glow), 1 draw call, fog-free. Follow the camera: dome.position.copy(camera.position) */
export function skyDome(zone = 'town', radius = 300) {
  const Z = ZONE[zone] || ZONE.town;
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTop: { value: C(Z.sky[0]) }, uMid: { value: C(Z.sky[1]) }, uHor: { value: C(Z.sky[2]) }, uSun: { value: new THREE.Vector3(0.4, 0.5, -0.75).normalize() }, uSunCol: { value: C(Z.rim[0]) } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 uTop, uMid, uHor, uSunCol; uniform vec3 uSun; varying vec3 vD;
      void main(){ float h = vD.y; vec3 c = mix(uHor, uMid, smoothstep(-0.02, 0.22, h)); c = mix(c, uTop, smoothstep(0.22, 0.75, h));
        float s = max(dot(vD, uSun), 0.0); c += uSunCol * (pow(s, 6.0) * 0.25 + pow(s, 60.0) * 0.5);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const d = new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 12), m); d.renderOrder = -1; d.frustumCulled = false; d.userData.noOutline = true; return d;
}
export function applyFog(scene, zone = 'town') { const Z = ZONE[zone] || ZONE.town; scene.fog = new THREE.Fog(Z.fog[0], Z.fog[1], Z.fog[2]); scene.background = C(Z.fog[0]); return scene.fog; }
/**
 * Key / fill / rim / hemisphere rig. Rim is a non-shadowing light kept opposite the camera (call rig.update(camera, focus)
 * once per frame) so silhouettes always get a warm edge. Shadows only on the key light.
 * opts: { shadows (true), mapSize (1024 phone / 2048 high), span (shadow box half-size) }
 */
export function lightRig(zone = 'town', opts = {}) {
  const Z = ZONE[zone] || ZONE.town, g = new THREE.Group();
  const hemi = new THREE.HemisphereLight(Z.hemi[0], Z.hemi[1], Z.hemi[2]);
  const key = new THREE.DirectionalLight(Z.key[0], Z.key[1]); key.position.set(6, 10, 7);
  const fill = new THREE.DirectionalLight(Z.fill[0], Z.fill[1]); fill.position.set(-8, 4, 5);
  const rim = new THREE.DirectionalLight(Z.rim[0], Z.rim[1]); rim.position.set(-3, 6, -9);
  g.add(hemi, key, key.target, fill, fill.target, rim, rim.target);
  if (opts.shadows !== false) {
    key.castShadow = true; const s = opts.span ?? 8; key.shadow.mapSize.set(opts.mapSize ?? 1024, opts.mapSize ?? 1024);
    Object.assign(key.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 0.5, far: 60 }); key.shadow.bias = -0.0005; key.shadow.normalBias = 0.03; key.shadow.radius = 3;
  }
  const _f = new THREE.Vector3(), _d = new THREE.Vector3();
  return {
    group: g, hemi, key, fill, rim,
    /** keep key light offset from focus (shadow box follows hero) and rim behind subject relative to camera */
    update(camera, focus = _f.set(0, 0, 0)) {
      key.position.set(focus.x + 6, focus.y + 10, focus.z + 7); key.target.position.copy(focus);
      if (camera) { _d.subVectors(focus, camera.position).setY(0).normalize(); rim.position.set(focus.x + _d.x * 10, focus.y + 6, focus.z + _d.z * 10); rim.target.position.copy(focus); }
      fill.target.position.copy(focus); fill.position.set(focus.x - 8, focus.y + 4, focus.z + 5);
    },
  };
}
/** renderer + post settings per quality. Bloom only on High (phones default to Medium). */
export const POST = {
  high: { pixelRatio: 2, shadows: true, shadowMap: 2048, outlines: true, bloom: { strength: 0.45, radius: 0.5, threshold: 0.86 }, embers: 1, grass: 1 },
  medium: { pixelRatio: 1.5, shadows: true, shadowMap: 1024, outlines: true, bloom: null, embers: 0.6, grass: 0.7 },
  low: { pixelRatio: 1, shadows: false, shadowMap: 0, outlines: false, bloom: null, embers: 0.3, grass: 0.4 },
};
export function applyRenderer(renderer, zone = 'town', quality = 'medium') {
  const Z = ZONE[zone] || ZONE.town, Q = POST[quality] || POST.medium;
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = Z.exposure ?? 1.05;
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, Q.pixelRatio));
  renderer.shadowMap.enabled = Q.shadows; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return Q;
}

// =====================================================================================
// FX: floating embers (signature ambient), sparkles
// =====================================================================================
const emberSprite = () => canvasTex('ember', 32, 32, (x) => { const g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); }, false);
/**
 * GPU-animated floating embers: one Points draw call; motion computed in the vertex shader (no per-frame CPU work).
 * opts: { count (60), radius (8), height (5), color, size (0.12 world), speed (0.35), center:[x,y,z] }
 * Call fx.update(t) each frame (sets one uniform), or share one time uniform: fx.material.uniforms.uTime = yourUniform.
 */
export function emberField(opts = {}) {
  const n = opts.count ?? 60, R = opts.radius ?? 8, Hh = opts.height ?? 5, r = rng(opts.seed ?? 5);
  const g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), s = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R; p.set([Math.cos(a) * d, r() * Hh, Math.sin(a) * d], i * 3); s[i] = r(); }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(s, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uH: { value: Hh }, uSize: { value: (opts.size ?? 0.12) * 300 }, uCol: { value: C(opts.color ?? PAL.amber) }, uSpeed: { value: opts.speed ?? 0.35 }, uMap: { value: emberSprite() } }]),
    vertexShader: `uniform float uTime, uH, uSize, uSpeed; attribute float aSeed; varying float vA;
      #include <common>
      #include <fog_pars_vertex>
      void main(){ vec3 p = position; float t = uTime * uSpeed * (0.6 + aSeed * 0.8);
        p.y = mod(p.y + t, uH); p.x += sin(t * 1.7 + aSeed * 40.0) * 0.35; p.z += cos(t * 1.3 + aSeed * 23.0) * 0.35;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
        float life = p.y / uH; vA = smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.7, 1.0, life)) * (0.6 + 0.4 * sin(uTime * 6.0 + aSeed * 60.0));
        gl_PointSize = uSize * (0.5 + aSeed * 0.7) / -mvPosition.z;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform vec3 uCol; uniform sampler2D uMap; varying float vA;
      #include <common>
      #include <fog_pars_fragment>
      void main(){ vec4 t = texture2D(uMap, gl_PointCoord); gl_FragColor = vec4(mix(uCol, vec3(1.0, 0.95, 0.8), t.r * 0.5), t.a * vA);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.userData.noOutline = true;
  if (opts.center) pts.position.set(...opts.center);
  pts.update = (t) => { m.uniforms.uTime.value = t; };
  return pts;
}

// =====================================================================================
// glTF: convert loaded (Blender-exported) characters / props to the Embervale toon look
// =====================================================================================
/**
 * Material role from (in priority order): material.userData.toon.role (glTF extras {"toon":{"role":"hair"}}),
 * the material NAME prefix (see STYLE-GUIDE "glTF material contract"), then PBR hints (metalness, emissive, alpha).
 */
export function gltfRole(m) {
  const ex = m.userData?.toon?.role; if (ex) return ex;
  const n = (m.name || '').toLowerCase();
  for (const [role, re] of [['face', /^(face|eye|eyes|brow|mouth|lash)/], ['skin', /^(skin|body)/], ['hair', /^hair/], ['gem', /^(gem|crystal|jewel)/], ['glow', /^(glow|emit|rune|fx)/],
    ['gold', /^gold/], ['metal', /^(metal|steel|iron|silver|bronze|plate|armor|armour)/], ['leather', /^(leather|hide|fur)/], ['cloth', /^(cloth|fabric|robe|cape|silk)/], ['wood', /^wood/], ['stone', /^(stone|rock)/], ['foliage', /^(leaf|leaves|foliage|grass)/]]) if (re.test(n)) return role;
  if ((m.metalness ?? 0) > 0.5) return 'metal';
  if (m.emissive && m.emissive.getHex() !== 0 && (m.emissiveIntensity ?? 1) > 0.4) return 'glow';
  return 'cloth';
}
/**
 * Replace every material under a loaded glTF scene with the cached Embervale toon equivalent and add outlines.
 * Works on SkinnedMesh (skinning/morphs are automatic in three). Base colour = map x color (+ vertex colours), emissive kept.
 * IMPORTANT: call it on the ASSEMBLED character (body + head + hair + gear), or pass opts.height = character height; the hair ring
 * and AO are placed relative to the character's height, so converting a hair .glb on its own puts the ring in the wrong place.
 * opts: { outline: S.OUTLINE.hero (false = none), shadows: true, hairRing: y (object space; default auto from hair bbox),
 *         height: character height in metres (default from bbox), roles: { materialName: role } overrides, ao: S.AO_HERO|null }
 * Returns { root, materials: Map(name -> toon material), roles: Map(name -> role) }.
 */
export function toonifyGLTF(root, opts = {}) {
  root.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(root), H = opts.height ?? Math.max(0.01, bb.max.y - bb.min.y);
  const PM = (opts.mode ?? globalThis.EMBER_TOON_MODE) !== 'v2';
  if (PM && opts.outline === OUTLINE.hero) opts = { ...opts, outline: PAINTED.outline }; // v3: callers passing the v2 hero width get the thin v3 line // v3 painted-albedo-first is the default; pass mode:'v2' for the old 4-band chrome look
  const out = new Map(), roles = new Map(), done = new Map(), cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
  const toLocalY = (o, yw) => o.worldToLocal(new THREE.Vector3(cx, yw, cz)).y; // object-space (bind pose) height of a world height
  root.traverse((o) => {
    if (!o.isMesh || o.userData.isOutline) return;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const localAO = (ao) => { const y0 = toLocalY(o, bb.min.y + ao[0] * H / 2.36), y1 = toLocalY(o, bb.min.y + ao[1] * H / 2.36); return [Math.round(y0 * 1000) / 1000, Math.round(y1 * 1000) / 1000, ao[2]]; };
    const conv = list.map((m) => {
      if (done.has(m)) return done.get(m);
      const role = opts.roles?.[m.name] || gltfRole(m); roles.set(m.name, role);
      const ex = m.userData?.toon || {};
      const base = { map: m.map || undefined, normalMap: m.normalMap || undefined, aoMap: m.aoMap || undefined, alphaMap: m.alphaMap || undefined, vertexColors: !!m.vertexColors,
        side: m.side === THREE.DoubleSide ? THREE.DoubleSide : undefined, alphaTest: m.alphaTest || (m.transparent && role !== 'glow' ? 0.5 : undefined), transparent: m.transparent && (role === 'glow' || role === 'face') ? true : undefined,
        emissive: m.emissive && m.emissive.getHex() ? m.emissive.getHex() : undefined, emissiveMap: m.emissiveMap || undefined, ei: m.emissiveIntensity ?? undefined, ao: opts.ao === null ? undefined : (role === 'skin' || role === 'cloth' || role === 'leather' || role === 'metal' || role === 'gold') ? localAO(opts.ao || AO_HERO) : undefined };
      if (base.normalMap && m.normalScale) base.normalScale = [m.normalScale.x, m.normalScale.y];
      const col = m.color ? m.color.getHex() : 0xffffff, rimC = ex.rim != null ? [ex.rimColor ?? 0xfff0d8, ex.rim, 0.55] : undefined;
      let t;
      if (PM) { // ---- v3 painted: albedo-first, 2 soft bands, warm shade, gentle rim, painted (non-chrome) metal, crisp angel ring
        const pr = (c) => rimC || [c, PAINTED.rim, 0.6], P0 = { ...base, ramp: 'painted', ao: base.ao ? [base.ao[0], base.ao[1], 0.82] : undefined };
        switch (role) {
          case 'face': t = toonMat(col, { ...P0, shade: SHADE.painted, rim: false, emissive: 0xffffff, emissiveMap: m.map || undefined, ei: 0.35, polygonOffset: true }); break;
          case 'hair': { const hb = new THREE.Box3().setFromObject(o); let ry = ex.ring ?? opts.hairRing; if (ry == null) ry = toLocalY(o, hb.max.y - (H / 6.0) * 0.3);
            const k = Math.abs(toLocalY(o, bb.min.y + H) - toLocalY(o, bb.min.y)) / H || 1;
            t = toonMat(col, { ...P0, ao: undefined, shade: ex.shade ?? SHADE.paintedHair, rim: pr(0xfff0e0), hair: { ringY: ry, width: (ex.ringWidth ?? PAINTED.hairRing.width) * k, strength: ex.sheen ?? PAINTED.hairRing.strength, zig: 3.6, color: ex.sheenColor ?? PAINTED.hairRing.color } }); break; }
          case 'gem': t = toonMat(lighten(col, 0.2), { ...P0, ao: undefined, flat: true, shade: 0xc0a8ff, emissive: base.emissive ?? col, ei: Math.max(0.7, base.ei ?? 0.7), rim: [0xffffff, 0.5, 0.5] }); break;
          case 'glow': t = toonMat(col, { ...P0, ao: undefined, rim: false, shade: 0xffffff, emissive: base.emissive ?? col, ei: base.ei ?? 1 }); break;
          case 'gold': case 'metal': { const M = PAINTED.metal; t = toonMat(col, { ...P0, shade: SHADE.paintedMetal, rim: pr(role === 'gold' ? 0xfff4c8 : 0xffffff), metal: { spec: mix(col, 0xffffff, 0.7), lo: Math.max(ex.metalLo ?? M.lo, 0.85), hi: Math.min(ex.metalHi ?? M.hi, 1.15), size: Math.max(ex.spec ?? M.size, 0.96) } }); break; } // clamped: v3 forbids chrome/plastic // painted glints live in the albedo; shader adds only a faint sky lift + small soft glint
          default: t = toonMat(col, { ...P0, shade: ex.shade ?? (role === 'skin' ? SHADE.painted : role === 'foliage' ? SHADE.foliage : SHADE.painted), rim: pr(0xfff0d8) });
        }
        if (role === 'face' || role === 'glow' || role === 'gem') t.userData.noOutline = true;
        done.set(m, t); out.set(m.name, t); return t;
      }
      switch (role) {
        case 'skin': t = toonMat(col, { ...base, shade: ex.shade ?? SHADE.skin, rim: rimC || [0xffe0d0, 0.3, 0.6] }); break;
        case 'face': t = toonMat(col, { ...base, shade: SHADE.skin, rim: false, emissive: 0xffffff, emissiveMap: m.map || undefined, ei: 0.3, polygonOffset: true }); break; // eyes keep a brightness floor
        case 'hair': { const hb = new THREE.Box3().setFromObject(o); let ry = ex.ring ?? opts.hairRing; if (ry == null) ry = toLocalY(o, hb.max.y - (H / 6.75) * 0.32);
          const k = Math.abs(toLocalY(o, bb.min.y + H) - toLocalY(o, bb.min.y)) / H || 1; // local units per metre
          t = toonMat(col, { ...base, shade: SHADE.hair, rim: rimC || [lighten(col, 0.5), 0.45, 0.5], hair: { ringY: ry, width: ex.ringWidth ?? Math.min(H * 0.0095, 0.022) * k, strength: ex.sheen ?? (base.map ? 0.42 : 0.6), zig: 3.2, color: ex.sheenColor ?? (base.map ? 0xffeedd : lighten(col, 0.7)) } }); break; } // thin warm ring; never a wide grey band
        case 'gem': t = toonMat(lighten(col, 0.15), { ...base, flat: true, ramp: 'crisp', shade: 0x8a6aff, emissive: base.emissive ?? col, ei: Math.max(0.8, base.ei ?? 0.8), rim: [0xffffff, 0.8, 0.45], metal: { spec: 0xffffff, lo: 0.75, hi: 1.25, size: 0.8 } }); break;
        case 'glow': t = toonMat(col, { ...base, rim: false, shade: 0xffffff, emissive: base.emissive ?? col, ei: base.ei ?? 1 }); break;
        case 'gold': case 'metal': { const gold = role === 'gold'; t = toonMat(col, { ...base, shade: SHADE.metal, ramp: 'crisp', rim: rimC || [gold ? 0xfff4c0 : 0xffffff, 0.35, 0.55], metal: { spec: gold ? 0xfff4c0 : mix(col, 0xffffff, 0.6), lo: ex.metalLo ?? (gold ? 0.5 : 0.55), hi: ex.metalHi ?? (gold ? 1.45 : 1.3), size: ex.spec ?? (m.roughness != null ? 0.84 + 0.1 * m.roughness : 0.88) } }); break; }
        case 'foliage': t = toonMat(col, { ...base, ramp: 'foliage', shade: SHADE.foliage, rim: rimC || [0xfff0a0, 0.3, 0.5] }); break;
        case 'stone': t = toonMat(col, { ...base, ramp: 'crisp', shade: SHADE.stone, rim: rimC || [0xffffff, 0.15, 0.6] }); break;
        default: t = toonMat(col, { ...base, shade: ex.shade ?? SHADE.warm, rim: rimC });
      }
      if (role === 'face' || role === 'glow' || role === 'gem') t.userData.noOutline = true;
      done.set(m, t); out.set(m.name, t); return t;
    });
    o.material = Array.isArray(o.material) ? conv : conv[0];
    if (opts.shadows !== false) { o.castShadow = !o.material.transparent; o.receiveShadow = true; }
    if (o.isSkinnedMesh) o.frustumCulled = false; // skinned bounds come from the bind pose; animated limbs leave them
    const r0 = roles.get((Array.isArray(o.material) ? list[0] : list[0]).name);
    if (r0 === 'face' || r0 === 'glow' || r0 === 'gem') o.userData.noOutline = true;
    if (r0 === 'hair') o.userData.outlineW = (opts.outline || (PM ? PAINTED.outline : OUTLINE.hero)) * 0.8;
  });
  if (opts.outline !== false) addOutline(root, { width: opts.outline || (PM ? PAINTED.outline : OUTLINE.hero), color: PM ? PAINTED.outlineColor : PAL.ink, minRadius: 0.03 }); // v3: thin warm outline
  return { root, materials: out, roles };
}

// =====================================================================================
// PROPORTIONS + BUDGETS (shared numbers; see STYLE-GUIDE.md)
// =====================================================================================
/**
 * Anime-realistic proportions (owner direction 2026-12: Fiesta x Final Fantasy x Diablo). Game units = metres-ish; the hero
 * keeps ~2.35 total height so nameplates/colliders barely move. 1 head = total / heads. Joint heights from the ground.
 */
export const PROPORTION = {
  hero: { heads: 6.75, total: 2.36, headR: 0.155, headSY: 1.12, headY: 2.165, eyeY: 2.15, chinY: 1.99, neckY: 1.9, shoulderY: 1.84, shoulderX: 0.22, chestY: 1.68, waistY: 1.4, hipY: 1.14, crotchY: 1.1, kneeY: 0.6, ankleY: 0.1, elbowY: 1.5, wristY: 1.18, fingertipY: 0.97, legRatio: 0.47 },
  heroF: { heads: 6.75, total: 2.27, scale: 0.962, shoulderX: 0.19, waistW: 0.86, hipW: 1.12, note: 'same rig scaled 0.962; narrower shoulders, wider hips, longer-looking legs via heeled boots' },
  npc: { heads: 6.5, total: 2.25, note: 'vary 2.05-2.45: elder 2.1 (stoop 8 deg), smith 2.4 (+15% width), child 1.45 (5 heads)' },
  burly: { heads: 6.5, total: 2.45, scale: 1.04, widthScale: 1.18 },
  elder: { heads: 6.25, total: 2.1, scale: 0.93, stoop: 0.14 },
};
export const BUDGET = {
  hero: { draws: 16, tris: 12000, trisTopSet: 15000, bones: 21, textures: 6, maxTex: 256, note: 'skinned: ~8 material buckets + ~6 outline hulls (hulls reuse the geometry; hidden by LOD beyond ~18 m)' },
  npc: { draws: 14, tris: 6000 },
  monster: { draws: 10, tris: 4000 }, elite: { draws: 14, tris: 6000 }, boss: { draws: 24, tris: 14000 },
  prop: { draws: 6, tris: 2500 }, propCluster: { draws: 12, tris: 8000 },
  scenePhone: { draws: 180, tris: 260000, lights: 4, shadowMap: 1024 }, scenePC: { draws: 320, tris: 600000, shadowMap: 2048 },
  faceTex: [384, 1024], fabricTex: 256, propTex: 128,
};
/** quick stats for budgets: { meshes, tris, materials } of an object tree (outline hulls counted) */
export function stats(root) {
  let meshes = 0, tris = 0; const mats = new Set();
  root.traverse((o) => { if (!o.isMesh && !o.isPoints && !o.isSprite) return; if (o.visible === false) return; meshes++; mats.add(o.material); const g = o.geometry; if (g) tris += (g.index ? g.index.count : g.attributes.position.count) / 3; });
  return { meshes, tris: Math.round(tris), materials: mats.size };
}
