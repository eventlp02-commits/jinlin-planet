import * as THREE from 'three';

// One illustrated plate feeds both the camera and the water. The street view is
// measured against the local tangent plane, so distant mountains track the globe.
let painting, loaded;
export function horizonTexture() {
  if (!painting) {
    const url = globalThis.jinlinArt?.['horizon.webp'] || new URL('./art/horizon.webp', import.meta.url).href;
    loaded = new Promise((resolve, reject) => {
      painting = new THREE.TextureLoader().load(url, resolve, undefined, reject);
      painting.wrapS = THREE.MirroredRepeatWrapping;
      painting.colorSpace = THREE.NoColorSpace;
    });
  }
  return painting;
}
export function horizonReady() { horizonTexture(); return loaded; }

export const horizonGLSL = `
uniform sampler2D jlHorizon;
vec3 jlPanorama(vec3 ray, vec3 up, float dip) {
  vec3 pole = abs(up.z) < .975 ? vec3(0.,0.,-1.) : vec3(1.,0.,0.);
  vec3 north = normalize(pole - up * dot(pole, up));
  vec3 east = cross(north, up);
  float heading = atan(dot(ray,east), dot(ray,north));
  float elevation = asin(clamp(dot(ray,up),-1.,1.));
  return texture2D(jlHorizon, vec2(.67 + heading*.31830989,
    clamp(.086 + (elevation + dip)*1.04, .008, .985))).rgb;
}
`;
