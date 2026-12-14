import * as THREE from 'three';
import { horizonGLSL, horizonTexture } from './horizon.js';

function artUrl(file) {
  return globalThis.jinlinArt?.[file] || new URL('./art/' + file, import.meta.url).href;
}

// Generate a procedural 33x33x33 Summer Afternoon filmic 3D LUT matching the measured
// warm-afternoon color response (creamy sunlight highlights, deep cerulean sky, crisp jade-emerald greens,
// warm coral terracotta pop, soft cool shadows) with zero external file latency.
function makeSummerAfternoonLut3D() {
  const N = 33;
  const data = new Uint8Array(N * N * N * 4);
  let idx = 0;
  for (let bi = 0; bi < N; bi++) {
    const b0 = bi / (N - 1);
    for (let gi = 0; gi < N; gi++) {
      const g0 = gi / (N - 1);
      for (let ri = 0; ri < N; ri++) {
        const r0 = ri / (N - 1);
        // Subtle warm afternoon neutral shift (R +1.1%, G -0.15%, B -2.1%)
        let r = r0 * 1.011;
        let g = g0 * 0.9985;
        let b = b0 * 0.979;
        // Sky cerulean deepening & purity when blue dominates
        const blueDom = Math.max(0, b0 - Math.max(r0, g0) * 0.85);
        r -= blueDom * 0.095;
        g += blueDom * 0.022;
        b += blueDom * 0.072;
        // Lush emerald-jade foliage & mint meadow clarity when green dominates
        const greenDom = Math.max(0, g0 - Math.max(r0, b0) * 0.90);
        r -= greenDom * 0.082;
        g += greenDom * 0.032;
        b -= greenDom * 0.048;
        // Warm coral terracotta & creamy peach clouds when red dominates
        const warmDom = Math.max(0, r0 - b0) * Math.max(0, r0 - g0 * 0.72);
        r += warmDom * 0.078;
        g -= warmDom * 0.024;
        b -= warmDom * 0.062;
        // Gentle airy shadow lift so darks stay painterly and never crush to muddy black
        const luma = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
        const shadowLift = Math.max(0, 1 - luma * 3.2) * 0.014;
        r = Math.min(1, Math.max(0, r + shadowLift * 0.85));
        g = Math.min(1, Math.max(0, g + shadowLift * 1.02));
        b = Math.min(1, Math.max(0, b + shadowLift * 1.18));
        data[idx++] = Math.round(r * 255);
        data[idx++] = Math.round(g * 255);
        data[idx++] = Math.round(b * 255);
        data[idx++] = 255;
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

// Summer Afternoon painterly post-process: ZERO black screen-space ink outlines,
// clean sunlit cerulean-to-icy-cyan sky, HSV watercolor atmospheric fog, and tetrahedral 33^3 3D LUT!
export function createFinish(renderer) {
  const type = renderer.extensions.has('EXT_color_buffer_float')
    ? THREE.HalfFloatType
    : THREE.UnsignedByteType;
  const buffer = new THREE.WebGLRenderTarget(1, 1, {
    type,
    depthBuffer: true,
    stencilBuffer: false,
    samples: Math.min(2, renderer.capabilities.maxSamples),
  });
  buffer.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  const bloom = Array.from(
    { length: 3 },
    () =>
      new THREE.WebGLRenderTarget(1, 1, {
        type,
        depthBuffer: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      }),
  );

  const screen = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    post = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  post.add(quad);

  const blurUniform = {
    source: { value: null },
    delta: { value: new THREE.Vector2() },
    first: { value: 0 },
  };
  const blur = new THREE.ShaderMaterial({
    uniforms: blurUniform,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    vertexShader: 'varying vec2 vUV;void main(){vUV=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `uniform sampler2D source;uniform vec2 delta;uniform float first;varying vec2 vUV;
    vec3 tap(vec2 p){vec3 c=texture2D(source,p).rgb;float b=max(c.r,max(c.g,c.b));return c*mix(1.,smoothstep(.63,1.65,b),first);}
    void main(){vec3 c=tap(vUV)*4.;c+=tap(vUV+delta)+tap(vUV-delta)+tap(vUV+vec2(delta.x,-delta.y))+tap(vUV+vec2(-delta.x,delta.y));gl_FragColor=vec4(c*.125,1.);}`,
  });

  const grainSize = 128,
    grain = new Uint8Array(grainSize * grainSize);
  let grainSeed = 50177;
  for (let i = 0; i < grain.length; i++) {
    grainSeed = (Math.imul(grainSeed, 1664525) + 1013904223) >>> 0;
    grain[i] = grainSeed >>> 24;
  }
  const air = new THREE.DataTexture(grain, grainSize, grainSize, THREE.RedFormat);
  air.wrapS = air.wrapT = THREE.RepeatWrapping;
  air.minFilter = air.magFilter = THREE.LinearFilter;
  air.needsUpdate = true;

  const lutTex = makeSummerAfternoonLut3D();
  const uniforms = {
    jlHorizon: { value: horizonTexture() },
    groundUp: { value: new THREE.Vector3() },
    timeTint: { value: new THREE.Vector2() },
    air: { value: air },
    skyFrame: { value: new THREE.Matrix3() },
    paint: { value: buffer.texture },
    zBuffer: { value: buffer.depthTexture },
    nearGlow: { value: bloom[0].texture },
    farGlow: { value: bloom[2].texture },
    tLUT: { value: lutTex },
    uLUTReady: { value: 1 },
    size: { value: new THREE.Vector2() },
    lens: { value: new THREE.Vector4() },
    planes: { value: new THREE.Vector2() },
    sunScreen: { value: new THREE.Vector2() },
    skyTop: { value: new THREE.Color() },
    horizon: { value: new THREE.Color() },
    glowColor: { value: new THREE.Color() },
    mist: { value: 0 },
    altitude: { value: 0 },
    night: { value: 0 },
    bloomGain: { value: 0 },
  };

  // Convert horizonGLSL (texture2D -> texture) for WebGL2 GLSL3
  const horizonGLSL3 = horizonGLSL.replaceAll('texture2D(', 'texture(');

  const finish = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    vertexShader: `
      out vec2 vUV;
      void main() {
        vUV = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      precision highp sampler3D;

      uniform sampler2D paint, zBuffer, nearGlow, farGlow, air;
      uniform sampler3D tLUT;
      uniform float uLUTReady;
      uniform mat3 skyFrame;
      uniform vec2 size, planes, sunScreen;
      uniform vec4 lens;
      uniform vec3 skyTop, horizon, glowColor;
      uniform float mist, night, bloomGain, altitude;
      uniform vec3 groundUp;
      uniform vec2 timeTint;
      in vec2 vUV;
      out vec4 outColor;

      ${horizonGLSL3}

      float distanceAt(vec2 uv) {
        float d = texture(zBuffer, uv).r;
        return planes.x * planes.y / (planes.y - d * (planes.y - planes.x));
      }
      vec3 pointAt(vec2 uv, float d) {
        return vec3((2.0 * uv - 1.0 + lens.zw) * lens.xy * d, -d);
      }
      vec3 viewNormalAt(vec2 uv, vec2 px) {
        float dC = distanceAt(uv);
        float dR = distanceAt(uv + vec2(px.x, 0.0));
        float dL = distanceAt(uv - vec2(px.x, 0.0));
        float dU = distanceAt(uv + vec2(0.0, px.y));
        float dD = distanceAt(uv - vec2(0.0, px.y));
        vec3 pC = pointAt(uv, dC);
        vec3 dpdx = abs(dR - dC) < abs(dL - dC)
          ? pointAt(uv + vec2(px.x, 0.0), dR) - pC
          : pC - pointAt(uv - vec2(px.x, 0.0), dL);
        vec3 dpdy = abs(dU - dC) < abs(dD - dC)
          ? pointAt(uv + vec2(0.0, px.y), dU) - pC
          : pC - pointAt(uv - vec2(0.0, px.y), dD);
        vec3 n = cross(dpdx, dpdy);
        float l = length(n);
        return l > 1e-6 ? n / l : vec3(0.0, 0.0, 1.0);
      }

      // Verbatim Abeto Messenger Tetrahedral 3D LUT interpolation (chunks.js L252)
      vec3 LUTLinearTosRGB(in vec3 value) {
        return mix(pow(max(value.rgb, vec3(0.0)), vec3(0.41666)) * 1.055 - vec3(0.055), value.rgb * 12.92, vec3(lessThanEqual(value.rgb, vec3(0.0031308))));
      }
      vec3 apply3DLUTTetrahedralSRGB(vec3 colSRGB, sampler3D lutTexture, float lutIntensity) {
        float lutSize = float(textureSize(lutTexture, 0).x);
        float scale = lutSize - 1.0;
        float texelSize = 1.0 / lutSize;
        vec3 rgb = clamp(colSRGB, 0.0, 1.0) * scale;
        vec3 p = floor(rgb);
        vec3 f = rgb - p;
        vec3 v1 = (p + 0.5) * texelSize;
        vec3 v4 = (p + 1.5) * texelSize;
        vec3 v2, v3, frac;
        if (f.r >= f.g) {
          if (f.g > f.b) { frac = f.rgb; v2 = vec3(v4.x, v1.y, v1.z); v3 = vec3(v4.x, v4.y, v1.z); }
          else if (f.r >= f.b) { frac = f.rbg; v2 = vec3(v4.x, v1.y, v1.z); v3 = vec3(v4.x, v1.y, v4.z); }
          else { frac = f.brg; v2 = vec3(v1.x, v1.y, v4.z); v3 = vec3(v4.x, v1.y, v4.z); }
        } else {
          if (f.b > f.g) { frac = f.bgr; v2 = vec3(v1.x, v1.y, v4.z); v3 = vec3(v1.x, v4.y, v4.z); }
          else if (f.r >= f.b) { frac = f.grb; v2 = vec3(v1.x, v4.y, v1.z); v3 = vec3(v4.x, v4.y, v1.z); }
          else { frac = f.gbr; v2 = vec3(v1.x, v4.y, v1.z); v3 = vec3(v1.x, v4.y, v4.z); }
        }
        vec4 n1 = texture(lutTexture, v1);
        vec4 n2 = texture(lutTexture, v2);
        vec4 n3 = texture(lutTexture, v3);
        vec4 n4 = texture(lutTexture, v4);
        vec4 weights = vec4(1.0 - frac.x, frac.x - frac.y, frac.y - frac.z, frac.z);
        vec4 result = weights * mat4(
          vec4(n1.r, n2.r, n3.r, n4.r),
          vec4(n1.g, n2.g, n3.g, n4.g),
          vec4(n1.b, n2.b, n3.b, n4.b),
          vec4(1.0)
        );
        return mix(colSRGB, result.rgb, lutIntensity);
      }

      // HSV helpers & Summer Afternoon atmospheric watercolor fog (preserves hue, pulls S->0.3, V->0.6)
      vec3 saRgb2Hsv(vec3 c) {
        vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
        vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
        vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
        float d = q.x - min(q.w, q.y);
        return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1.0e-10)), d / (q.x + 1.0e-10), q.x);
      }
      vec3 saHsv2Rgb(vec3 c) {
        vec3 rgb = clamp(abs(mod(c.x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
        return c.z * mix(vec3(1.0), rgb, c.y);
      }
      vec3 applySummerHsvFog(vec3 colSRGB, float dist, float alt, float isNight) {
        float effDist = max(0.0, dist - alt * 0.85);
        float fogDist = clamp((effDist - 40.0) / 260.0, 0.0, 1.0) * (1.0 - isNight * 0.75);
        vec3 hsv = saRgb2Hsv(clamp(colSRGB, 0.0, 1.0));
        hsv.z = mix(hsv.z, 0.68, fogDist * 0.45);
        hsv.y = mix(hsv.y, 0.30, fogDist * 0.55);
        return saHsv2Rgb(hsv);
      }

      // ACES Filmic tone mapping matching Three.js ACESFilmicToneMapping
      vec3 acesFilm(vec3 x) {
        const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }

      void main() {
        vec4 color = texture(paint, vUV);
        // Pure Summer Afternoon sky formula: crisp cerulean zenith #248fd5 -> icy cyan #caf0fe -> luminous horizon mist #d8eeff
        vec3 saHorizon = vec3(0.792, 0.941, 0.996); // #caf0fe
        vec3 saHorizonMist = vec3(0.847, 0.933, 1.000); // #d8eeff
        vec3 saZenith = vec3(0.141, 0.561, 0.835); // #248fd5
        float skyCurve = smoothstep(-0.18, 1.06, vUV.y);
        skyCurve = skyCurve * skyCurve * (3.0 - 2.0 * skyCurve);
        vec3 summerDaySky = mix(saHorizon, saZenith, skyCurve);
        vec3 sky = mix(horizon, skyTop, smoothstep(-0.22, 1.14, vUV.y - 0.08 * vUV.x));
        if (color.a < 0.97) {
          vec3 ray = normalize(skyFrame * vec3((2.0 * vUV - 1.0 + lens.zw) * lens.xy, -1.0));
          float dip = acos(clamp(92.0 / (92.0 + altitude), 0.001, 1.0));
          vec3 groundSky = jlPanorama(ray, groundUp, dip);
          float elev = dot(ray, groundUp);
          // Day mode stays pure crystal-clear cerulean Summer Afternoon sky (no muddy grey horizon.webp wash!)
          float screenSky = smoothstep(0.10, 0.76, vUV.y);
          float walkCurve = clamp((elev + 0.02) / 0.28, 0.0, 1.0);
          walkCurve = walkCurve * walkCurve * (3.0 - 2.0 * walkCurve);
          float blueAmt = clamp(max(walkCurve * 0.88, screenSky * 0.96), 0.0, 1.0);
          vec3 saWalkSky = mix(saHorizon, saZenith, blueAmt);
          saWalkSky = mix(saWalkSky, saHorizonMist, clamp((0.04 - elev) / 0.12, 0.0, 1.0) * 0.72);
          float globeFactor = smoothstep(32.0, 92.0, altitude);
          vec3 pureDay = mix(saWalkSky, summerDaySky, globeFactor);

          float lightness = dot(groundSky, vec3(0.27, 0.58, 0.15));
          vec3 dawn = mix(vec3(0.56, 0.74, 0.86), vec3(0.99, 0.88, 0.76), smoothstep(0.55, 0.0, elev));
          vec3 sunset = mix(vec3(0.52, 0.50, 0.68), vec3(0.99, 0.76, 0.56), smoothstep(0.48, -0.02, elev));
          vec3 nocturne = mix(vec3(0.035, 0.073, 0.158), vec3(0.18, 0.27, 0.41), pow(lightness, 1.45));
          sky = mix(pureDay, dawn, timeTint.x * 0.85);
          sky = mix(sky, sunset, timeTint.y * 0.88);
          sky = mix(sky, mix(sky, nocturne, 0.92), night);

          vec2 uv = vec2(atan(ray.x, ray.z) * 0.159155, asin(clamp(ray.y, -1.0, 1.0)) * 0.31831);
          float broad = texture(air, uv * vec2(0.22, 0.5)).r;
          float ribbon = texture(air, uv * vec2(0.53, 1.8) + vec2(0.1, broad * 0.017)).r;
          float silk = texture(air, uv * vec2(2.2, 4.1) + 0.018 * ribbon).r;
          float veil = smoothstep(0.46, 0.78, broad * 0.48 + ribbon * 0.34 + silk * 0.18);
          sky = mix(sky, mix(vec3(1.0, 0.90, 0.77), vec3(0.46, 0.58, 0.73), night), veil * (0.045 - 0.02 * night));
        }
        float sunD = length((vUV - sunScreen) * vec2(size.x / size.y, 1.0));
        sky = mix(sky, glowColor, (0.34 - 0.14 * night) * exp(-4.4 * sunD) + 0.24 * exp(-18.0 * sunD));
        sky += (fract(sin(dot(gl_FragCoord.xy, vec2(12.989, 72.713))) * 37123.57) - 0.5) * 0.0025;

        vec3 light = vec3(0.0);
        if (bloomGain > 0.001) light = (texture(nearGlow, vUV).rgb * 0.23 + texture(farGlow, vUV).rgb * 0.77) * bloomGain;
        if (color.a < 0.003) {
          vec3 skyOut = clamp(sky + min(light, vec3(0.15)), 0.0, 1.0);
          if (uLUTReady > 0.5) {
            skyOut = apply3DLUTTetrahedralSRGB(skyOut, tLUT, mix(0.45, 0.20, night));
          }
          outColor = vec4(skyOut, 1.0);
          return;
        }

        color.rgb /= max(0.001, color.a);
        float d = distanceAt(vUV);

        // Airy, clean SSAO contact grounding (subtle so Summer Afternoon cel surfaces stay bright & sculptural!)
        vec3 p = pointAt(vUV, d);
        vec3 normal = normalize(cross(dFdx(p), dFdy(p)));
        float radius = clamp(1.35 * size.y / (2.0 * lens.y * d), 2.0, 18.0);
        float shade = 0.0;
        for (int i = 0; i < 5; i++) {
          float a = float(i) * 2.39996 + 0.45;
          vec2 uv = vUV + vec2(cos(a), sin(a)) * radius * (0.31 + 0.14 * float(i)) / size;
          vec3 delta = pointAt(uv, distanceAt(uv)) - p;
          float len = length(delta);
          shade += max(0.0, dot(normal, delta) / max(0.001, len) - 0.13) * (1.0 - smoothstep(0.10, 2.1, len));
        }
        // Crisp painterly contact grounding SSAO (keeps sunlit walls bright while grounding bases & planters!)
        color.rgb *= 1.0 - min(0.155, shade * 0.088) * vec3(0.76, 0.82, 0.92);

        // ZERO black screen-space ink outlines & ZERO ACES muddiness in daytime!
        // Direct Linear -> soft highlight shoulder (>0.92) -> sRGB -> Summer Afternoon HSV fog -> Tetrahedral 33^3 3D LUT!
        vec3 hdr = color.rgb + light;
        vec3 softShoulder = min(hdr, 0.92 + 0.08 * tanh(max(hdr - 0.92, vec3(0.0)) * 1.8));
        vec3 mapped = mix(softShoulder, acesFilm(hdr * mix(1.06, 0.82, night)), night * 0.85);
        vec3 srgb = LUTLinearTosRGB(clamp(mapped, 0.0, 1.0));

        // Summer Afternoon HSV atmospheric watercolor haze (keeps hue, softens distant saturation & value)
        srgb = applySummerHsvFog(srgb, d, altitude, night);

        if (uLUTReady > 0.5) {
          float lutStrength = mix(0.95, 0.35, night);
          srgb = apply3DLUTTetrahedralSRGB(srgb, tLUT, lutStrength);
        }

        // Whisper of warm creamy afternoon / golden-hour sun-halation
        float sunVeil = (1.0 - night * 0.85) * exp(-3.2 * sunD) * (0.052 + 0.045 * timeTint.y + 0.025 * timeTint.x);
        srgb += glowColor * sunVeil;
        // Tactile gouache watercolor paper micro-grain (midtones only, zero muddy darks)
        float pLuma = dot(srgb, vec3(0.299, 0.587, 0.114));
        float paperTex = texture(air, gl_FragCoord.xy / 148.0).r - 0.5;
        srgb += paperTex * 0.014 * (4.0 * pLuma * (1.0 - pLuma)) * (1.0 - night * 0.5);
        srgb = clamp(srgb, 0.0, 1.0);

        float aerial = mist * min(0.45, smoothstep(22.0, 220.0, max(0.0, d - altitude * 0.83)) * 0.45);
        outColor = vec4(mix(sky, mix(srgb, horizon, aerial), min(1.0, color.a)), 1.0);
      }
    `,
  });

  function size() {
    renderer.getDrawingBufferSize(uniforms.size.value);
    const { x, y } = uniforms.size.value;
    buffer.setSize(x, y);
    bloom.forEach((rt, i) =>
      rt.setSize(Math.max(1, Math.ceil(x / (4 << i))), Math.max(1, Math.ceil(y / (4 << i)))),
    );
  }
  const projected = new THREE.Vector3();
  function render(scene, camera, sky) {
    const s = sky.state;
    uniforms.skyFrame.value.setFromMatrix4(camera.matrixWorld);
    uniforms.groundUp.value.copy(camera.position).normalize();
    uniforms.timeTint.value.set(s.morning, s.dusk);
    projected.copy(sky.orb.position).project(camera);
    uniforms.sunScreen.value.set(
      projected.z > 1 || projected.z < -1 ? -4 : projected.x * 0.5 + 0.5,
      projected.y * 0.5 + 0.5,
    );
    uniforms.skyTop.value.copy(s.top);
    uniforms.horizon.value.copy(s.horizon);
    uniforms.glowColor.value.copy(s.glow);
    uniforms.mist.value = s.mist;
    uniforms.altitude.value = Math.max(0, camera.position.length() - 92);
    uniforms.night.value = s.night;
    const m = camera.projectionMatrix.elements;
    uniforms.lens.value.set(1 / m[0], 1 / m[5], m[8], m[9]);
    uniforms.planes.value.set(camera.near, camera.far);
    renderer.setRenderTarget(buffer);
    renderer.render(scene, camera);
    const calls = renderer.info.render.calls,
      triangles = renderer.info.render.triangles;
    const gain = 0.34 * s.night + 0.13 * s.dusk + 0.065 * s.morning;
    uniforms.bloomGain.value = gain;
    if (gain > 0.001) {
      quad.material = blur;
      let source = buffer;
      for (let i = 0; i < bloom.length; i++) {
        const rt = bloom[i];
        blurUniform.source.value = source.texture;
        blurUniform.delta.value.set(1.65 / source.width, 1.65 / source.height);
        blurUniform.first.value = Number(i === 0);
        renderer.setRenderTarget(rt);
        renderer.render(post, screen);
        source = rt;
      }
    }
    quad.material = finish;
    renderer.setRenderTarget(null);
    renderer.render(post, screen);
    return { calls: calls + 1 + (gain > 0.001 ? 3 : 0), triangles };
  }
  size();
  return { size, render };
}
