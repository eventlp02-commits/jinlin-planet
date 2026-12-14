import * as THREE from 'three';

// A single travelling gust moves through the rice, hanging lanterns, grass and crowns.
// Its projection onto the local tangent keeps leaves on the far side of the globe upright.
export const windUniform = { value: 0 };
export const sunDirUniform = { value: new THREE.Vector3(0.7, 0.6, -0.3) };
// x = morning, y = dusk, z = night
export const periodUniform = { value: new THREE.Vector3(0, 0, 0) };
let _rampTex = null, rampReady;
export function summerRampReady() {
  summerRampTexture();
  return rampReady;
}
export function summerRampTexture() {
  if (!_rampTex) {
    const url = globalThis.jinlinArt?.['jinlin_ramps.png'] || new URL('./art/jinlin_ramps.png', import.meta.url).href;
    rampReady = new Promise((resolve, reject) => {
      _rampTex = new THREE.TextureLoader().load(url, resolve, undefined, reject);
    });
    _rampTex.colorSpace = THREE.SRGBColorSpace;
    _rampTex.flipY = false;
    _rampTex.wrapS = THREE.ClampToEdgeWrapping;
    _rampTex.wrapT = THREE.ClampToEdgeWrapping;
    _rampTex.minFilter = THREE.LinearFilter;
    _rampTex.magFilter = THREE.LinearFilter;
    _rampTex.generateMipmaps = false;
  }
  return _rampTex;
}
export const rampUniform = { value: null };
export const summerRampGLSL = `
uniform sampler2D jlRampTex;
uniform vec3 jlPeriod;
vec3 saSampleRamp(float rowIdx, float u) {
  return texture2D(jlRampTex, vec2(clamp(u, 0.015, 0.985), (rowIdx * 4.0 + 2.0) / 400.0)).rgb;
}
vec3 saTintPeriod(vec3 col, float u) {
  vec3 morningTint = mix(vec3(0.92, 0.94, 1.04), vec3(1.06, 0.97, 0.90), smoothstep(0.32, 0.72, u));
  vec3 duskTint = mix(vec3(0.76, 0.70, 0.96), vec3(1.18, 0.84, 0.62), smoothstep(0.32, 0.72, u));
  vec3 nightTint = mix(vec3(0.20, 0.27, 0.46), vec3(0.36, 0.44, 0.66), smoothstep(0.24, 0.78, u));
  col *= mix(vec3(1.0), morningTint, jlPeriod.x);
  col *= mix(vec3(1.0), duskTint, jlPeriod.y);
  col *= mix(vec3(1.0), nightTint, jlPeriod.z);
  return col;
}
vec3 saCelShadeAlbedo(vec3 baseLinear, float u) {
  vec3 sh = baseLinear * vec3(0.46, 0.54, 0.70);
  vec3 md = baseLinear * vec3(1.04, 1.03, 0.99);
  vec3 lt = baseLinear * vec3(1.18, 1.13, 1.02);
  float b1 = smoothstep(0.32, 0.39, u);
  float b2 = smoothstep(0.69, 0.77, u);
  return saTintPeriod(mix(sh, mix(md, lt, b2), b1), u);
}`;
export const summerShadowGLSL = `
float saHalfShadow(vec3 geomNorm) {
  float saShadow = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0 && defined( RE_Direct )
    DirectionalLightShadow saDls = directionalLightShadows[ 0 ];
    saShadow = receiveShadow ? getShadow( directionalShadowMap[ 0 ], saDls.shadowMapSize, saDls.shadowIntensity, saDls.shadowBias, saDls.shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.0;
  #endif
  saShadow = smoothstep(0.10, 0.90, saShadow);
  float saNdotL = 0.5;
  #if NUM_DIR_LIGHTS > 0
    saNdotL = dot(geomNorm, directionalLights[ 0 ].direction);
  #endif
  return clamp((saNdotL * 0.5 + 0.5) * mix(0.14, 1.0, saShadow), 0.015, 0.985);
}`;
// 8-point decaying spherical world-space trail (slots 0..6: protagonist footsteps, slot 7: physics basketball).
export const trailUniform = {
  value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)),
};
export const windGLSL = `
uniform float jlWindTime;
vec3 jlWind(vec3 p) {
  vec3 normal = normalize(p);
  vec3 air = vec3(.87,.23,-.39);
  vec3 along = air-normal*dot(normal,air);
  vec3 across = cross(normal,along);
  float t = jlWindTime;
  float front = sin(dot(p,vec3(.078,.052,-.096))-t*.92
                   +.84*sin(dot(p,vec3(.048,-.039,.034))-t*.38));
  float gust = smoothstep(-.25, .95, front);
  float eddy = sin(dot(p,vec3(-.33,.19,.24))+t*1.48);
  float flutter = sin(dot(p,vec3(.52,-.27,.41))-t*2.35);
  return along*(.11+.20*gust+.065*eddy+.025*flutter)
       + across*(.055*eddy+.038*sin(t*.86+front*3.2))
       + normal*(.022*gust*flutter);
}`;

// Shared Summer Afternoon drifting overhead cloud shadows (dual counter-drifting cloud layers, 0.72..1.0)
export const summerCloudShadowGLSL = `
float saCloudLayer(vec3 p) {
  float a = sin(dot(p, vec3(0.041, 0.019, 0.036))) * 0.5 + 0.5;
  float b = sin(dot(p, vec3(-0.029, 0.033, 0.047)) + 1.7) * 0.5 + 0.5;
  float c = sin(dot(p, vec3(0.068, -0.025, -0.052)) - 0.9) * 0.5 + 0.5;
  return a * 0.45 + b * 0.35 + c * 0.20;
}
float summerCloudShadow(vec3 wPos, float t, float minShade) {
  vec3 p1 = wPos + vec3(t * 1.18 + 31.2, 0.0, t * 2.15 - 23.3);
  vec3 p2 = wPos + vec3(-t * 1.05 - 65.1, 0.0, t * 1.32 - 34.2);
  float m1 = saCloudLayer(p1);
  float m2 = saCloudLayer(p2);
  float cloud = smoothstep(0.18, 0.78, m1 * m2 * 1.35);
  return mix(minShade, 1.0, cloud);
}`;

export const trailGLSL = `
uniform vec4 jlTrail[8];
vec3 jlTrailPush(vec3 p) {
  vec3 n = normalize(p);
  vec3 push = vec3(0.);
  for (int i = 0; i < 8; i++) {
    vec4 tr = jlTrail[i];
    if (tr.w <= .005) continue;
    vec3 d = p - tr.xyz;
    vec3 tang = d - n * dot(d, n);
    float dist = length(tang);
    float rad = i == 7 ? .56 : .76;
    if (dist < rad) {
      float f = 1. - dist / rad;
      f = f * f * tr.w;
      vec3 dir = dist > .001 ? tang / dist : normalize(cross(n, vec3(0., 0., 1.) + vec3(.01, 0., 0.)));
      push += dir * (f * .16) - n * (f * .07);
    }
  }
  return push;
}`;

// Matrix columns are mutually perpendicular, including when an instance is scaled.
// Projecting the displacement back to the primitive keeps the wind in metres.
export function instancedWind(shader, weight, withTrail = false) {
  shader.uniforms.jlWindTime = windUniform;
  if (withTrail) shader.uniforms.jlTrail = trailUniform;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\n' + windGLSL + (withTrail ? '\n' + trailGLSL : ''))
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      mat4 jlFrame=modelMatrix*instanceMatrix;
      vec3 jlWorldBase=jlFrame[3].xyz;
      vec3 jlGust=jlWind(jlWorldBase)*(${weight});
      ${withTrail ? `jlGust += jlTrailPush(jlWorldBase)*smoothstep(.03,.38,position.y);` : ''}
      transformed+=vec3(dot(jlGust,jlFrame[0].xyz)/max(.00001,dot(jlFrame[0].xyz,jlFrame[0].xyz)),
                        dot(jlGust,jlFrame[1].xyz)/max(.00001,dot(jlFrame[1].xyz,jlFrame[1].xyz)),
                        dot(jlGust,jlFrame[2].xyz)/max(.00001,dot(jlFrame[2].xyz,jlFrame[2].xyz)));`,
    );
}
