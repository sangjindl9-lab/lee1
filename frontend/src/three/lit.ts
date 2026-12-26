import * as T from 'three'

/** 층마다 공유하는 조명 정보: 바닥 평면에 구운 빛 지도 + 벽·기둥이 솟아오르는 연출 */
export interface FloorU { uLM: { value: T.Texture | null }; uLMin: { value: T.Vector2 }; uLSize: { value: T.Vector2 }; uLI: { value: number }; uFY: { value: number }; uCeil: { value: number }; uRise: { value: number }; uCut: { value: number }; uPop: { value: number }; uBig: { value: number }; uPix: { value: number } }
export const G = { uBig: { value: 1 }, uPix: { value: 0.001 } }
export function floorUniforms(): FloorU { return { uLM: { value: null }, uLMin: { value: new T.Vector2() }, uLSize: { value: new T.Vector2(1, 1) }, uLI: { value: 0 }, uFY: { value: 0 }, uCeil: { value: 2.7 }, uRise: { value: 1 }, uCut: { value: 99 }, uPop: { value: 1 }, ...G } }

const VHEAD = `varying vec3 vWP; varying vec3 vWN; uniform float uRise; uniform float uCut; uniform float uFY; uniform float uPop; uniform float uBig; uniform float uPix;
#ifdef RISE
attribute float aDelay;
#endif
#ifdef DEV
attribute vec4 aFx; attribute vec4 aPv; varying vec4 vFx;
#endif
#ifdef PIPE
uniform float uR; uniform float uK;
#endif
`
const RISE = `
#ifdef RISE
{ float k = clamp(uRise * 1.75 - aDelay * 0.75, 0.0, 1.0); k = 1.0 - pow(1.0 - k, 3.0); transformed.y = min(transformed.y, uCut) * max(k, 0.0005); }
#endif
#ifdef DEV
{ vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float dd = distance(cameraPosition, ip);
  float aSz = aPv.w; float s = clamp(uBig * uPix * dd / aSz, 1.0, max(1.0, min(5.0, 0.62 / aSz))); float pop = clamp(uPop * 2.4 - aFx.w * 1.4, 0.0, 1.0); pop = pop < 1.0 ? pop * pop * (2.70158 * pop - 1.70158) + pop * (1.0 - pop) : 1.0;
  transformed = aPv.xyz + (transformed - aPv.xyz) * s * max(pop, 0.0001); }
#endif
#ifdef PIPE
{ float dd = distance(cameraPosition, (modelMatrix * vec4(position, 1.0)).xyz); transformed += objectNormal * uR * (clamp(max(uBig, 1.0) * uPix * dd * uK / uR, 1.0, 1.0 + uK * 32.0) - 1.0); }
#endif
`
const VEND = `
{ vec4 wp_ = vec4(transformed, 1.0); vec3 n_ = objectNormal;
#ifdef USE_INSTANCING
 wp_ = instanceMatrix * wp_; n_ = mat3(instanceMatrix) * n_;
#endif
 vWP = (modelMatrix * wp_).xyz; vWN = normalize(mat3(modelMatrix) * n_);
#ifdef DEV
 vFx = aFx;
#endif
}
`
const FHEAD = `varying vec3 vWP; varying vec3 vWN; uniform sampler2D uLM; uniform vec2 uLMin; uniform vec2 uLSize; uniform float uLI; uniform float uFY; uniform float uCeil;
#ifdef DEV
varying vec4 vFx;
#endif
`
const FLIT = `
if (uLI > 0.0) {
  vec3 wn_ = vWN * (gl_FrontFacing ? 1.0 : -1.0);
  vec2 luv = (vWP.xz + wn_.xz * 0.2 - uLMin) / uLSize;
  float h_ = clamp((vWP.y - uFY) / uCeil, 0.0, 1.35);
  if (luv.x > 0.0 && luv.y > 0.0 && luv.x < 1.0 && luv.y < 1.0 && h_ > -0.02) {
    vec2 q_ = vec2(luv.x, 1.0 - luv.y), e_ = vec2(0.065) / uLSize;
    vec3 lm_ = (texture2D(uLM, q_).rgb * 2.0 + texture2D(uLM, q_ + e_).rgb + texture2D(uLM, q_ - e_).rgb + texture2D(uLM, q_ + vec2(e_.x, -e_.y)).rgb + texture2D(uLM, q_ + vec2(-e_.x, e_.y)).rgb) / 6.0;
    lm_ = lm_ * 1.7 / (1.0 + 1.25 * lm_);
    float f_ = wn_.y < -0.5 ? 0.46 : mix(1.0, 0.6, smoothstep(0.4, 1.0, h_));
    if (abs(wn_.y) < 0.5) f_ *= 0.84;
    if (h_ > 1.04) f_ *= 0.1;
    reflectedLight.indirectDiffuse += diffuseColor.rgb * lm_ * uLI * f_;
  }
}
`
const CUTFACE = `#include <opaque_fragment>
#ifdef CUTFACE
if (!gl_FrontFacing) gl_FragColor = vec4(0.082, 0.09, 0.098, gl_FragColor.a);
#endif
`
export function lit<M extends T.MeshStandardMaterial>(m: M, u: FloorU, opt: { rise?: boolean; glow?: boolean; dev?: boolean; pipe?: number; cutface?: boolean } = {}): M {
  m.defines = { ...(m.defines || {}), ...(opt.rise ? { RISE: 1 } : {}), ...(opt.dev ? { DEV: 1 } : {}), ...(opt.pipe ? { PIPE: 1 } : {}), ...(opt.cutface ? { CUTFACE: 1 } : {}) }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u); if (opt.pipe) { s.uniforms.uR = { value: opt.pipe }; s.uniforms.uK = (m.userData.uK ||= { value: 0.1 }) }
    s.vertexShader = VHEAD + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + RISE).replace('#include <project_vertex>', '#include <project_vertex>' + VEND)
    s.fragmentShader = FHEAD + s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>' + FLIT).replace('#include <opaque_fragment>', CUTFACE)
    if (opt.dev) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + (opt.glow ? 'totalEmissiveRadiance *= vFx.x;\n' : '') + 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.34, 0.35), vFx.z * 0.72); totalEmissiveRadiance *= 1.0 - vFx.z * 0.85; totalEmissiveRadiance += vec3(0.02, 0.62, 0.3) * vFx.y;')
  }
  m.customProgramCacheKey = () => 'lit3' + JSON.stringify(m.defines) + (opt.glow ? 'G' : '')
  return m
}
export function riseDepth(u: FloorU) {
  const d = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide })
  d.onBeforeCompile = (s) => { Object.assign(s.uniforms, u); s.vertexShader = `#define RISE 1\nuniform float uRise; uniform float uCut;\nattribute float aDelay;\n` + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + RISE.slice(0, RISE.indexOf('#ifdef DEV'))) }
  d.customProgramCacheKey = () => 'riseD'
  return d
}
