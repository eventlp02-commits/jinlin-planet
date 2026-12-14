import {
  windUniform,
  windGLSL,
  summerCloudShadowGLSL,
  summerRampGLSL,
  summerShadowGLSL,
  summerRampTexture,
  periodUniform,
} from './wind.js';

// Pure Summer Afternoon architectural cel-ramp shader:
// - Smooth flat pastel pigments (sampled via high-LOD pigment centroid in daytime, ZERO photographic brick/speckle noise!)
// - Pure Half-Lambert * PCF soft shadow 3-band color ramp (jinlin_ramps.png) + drifting cloud shadows
// - Crisp stained-glass Manchu lattice panes by day; warm lanterns & candlelit windows by night
export function paintArchitecture(material, atlas, night) {
  material.onBeforeCompile = (s) => {
    s.uniforms.pigmentArray = { value: atlas };
    s.uniforms.jlWindTime = windUniform;
    s.uniforms.villageNight = night;
    s.uniforms.jlRampTex = { value: summerRampTexture() };
    s.uniforms.jlPeriod = periodUniform;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float pigment;
        attribute vec4 joinery;
        varying vec3 vPaint, vTimber, vArchWPos, vArchRawCol;
        varying float vSurface, vPigmentIdx;
        ${windGLSL}`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vPaint = vec3(uv,pigment);
        vTimber = joinery.xyz / 512.;
        vSurface = joinery.w;
        vPigmentIdx = pigment;
        #ifdef USE_COLOR
          vArchRawCol = color;
        #else
          vArchRawCol = vec3(1.0);
        #endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (joinery.w == 4. || joinery.w == 2. || joinery.w == 5.) {
          vec3 w=(modelMatrix*vec4(transformed,1.)).xyz;
          vec3 gust=jlWind(w);
          gust -= normalize(w)*dot(normalize(w),gust);
          float weight = joinery.w==4. ? smoothstep(.12,3.3,vTimber.y) : .21;
          transformed += gust*weight;
        }
        vArchWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform highp sampler2DArray pigmentArray;
        uniform float villageNight;
        uniform float jlWindTime;
        varying vec3 vPaint, vTimber, vArchWPos, vArchRawCol;
        varying float vSurface, vPigmentIdx;
        ${summerCloudShadowGLSL}
        ${summerRampGLSL}
        vec3 archRgb2Hsv(vec3 c) {
          vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
          vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
          vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
          float d = q.x - min(q.w, q.y);
          return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1.0e-10)), d / (q.x + 1.0e-10), q.x);
        }
        float stroke(float v,float thickness) {
          float w=max(.003,fwidth(v));
          return (1.-smoothstep(thickness,thickness+w,abs(fract(v+.5)-.5)))*(1.-smoothstep(.23,.53,w));
        }
        float brushed(vec3 q){
          return .5+.25*(sin(dot(q,vec3(1.7,2.3,.67)))+sin(dot(q,vec3(-.71,1.3,2.81))));
        }
        float brickHash(vec2 p){
          return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);
        }`,
      )
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
      .replace(
        '#include <map_fragment>',
        `
        // Sample clean pigment centroid in daytime so ZERO photographic brick/speckle grit mars cel silhouettes!
        vec3 pigLod = textureLod(pigmentArray, vec3(0.5, 0.5, vPigmentIdx), 8.0).rgb;
        vec3 pigTex = texture(pigmentArray, vPaint).rgb;
        vec3 basePig = mix(pigLod, pigTex, 0.14 + villageNight * 0.25);
        diffuseColor.rgb *= basePig;
        vec3 localCross = abs(cross(dFdx(vTimber),dFdy(vTimber)));
        vec3 axis = localCross / max(.000001,length(localCross));
        if(vSurface==6.) {
          // Crisp low-frequency barrel-tile flute rhythm close up only
          vec2 slope = axis.x > axis.z ? vTimber.zx : vTimber.xz;
          float flute = slope.x * 5.2;
          float fade = 1. - smoothstep(0.18, 0.55, fwidth(flute));
          diffuseColor.rgb *= 1.0 + fade * 0.055 * cos(6.283185 * flute);
        } else if (vSurface==7. || vPaint.z==15. || vPaint.z==26.) {
          float groundAO = smoothstep(0.0, 0.45, vTimber.y);
          diffuseColor.rgb *= mix(0.92, 1.03, groundAO);
        } else if(vSurface==1. || vSurface==9.) {
          // Clean geometric Lingnan Manchu windows (solid cobalt/emerald/amber/ruby blocks + crisp mullion)
          vec2 mGrid = vec2(vTimber.x + vTimber.z, vTimber.y) * 4.4;
          float mullion = max(stroke(mGrid.x, 0.072), stroke(mGrid.y, 0.072));
          float paneId = brickHash(floor(mGrid));
          vec3 stained = paneId < 0.28 ? vec3(0.28, 0.58, 0.84)
                       : paneId < 0.56 ? vec3(0.36, 0.74, 0.58)
                       : paneId < 0.80 ? vec3(0.90, 0.72, 0.34)
                       : vec3(0.84, 0.38, 0.36);
          vec3 glassDay = mix(stained, vec3(0.26, 0.18, 0.14), mullion * 0.90);
          diffuseColor.rgb = mix(glassDay, diffuseColor.rgb, villageNight);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        if (vSurface == 1. || vSurface == 9.) {
          roughnessFactor = mix(0.18, 0.72, villageNight);
        } else {
          roughnessFactor = 0.94;
        }`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float archU = saHalfShadow(geometryNormal);
        float archCloud = mix(summerCloudShadow(vArchWPos, jlWindTime, 0.74), 1.0, villageNight);

        // Perceptual semantic material classification mapped directly onto authored 100-band Summer Afternoon ramps
        vec3 rawLinear = vArchRawCol * textureLod(pigmentArray, vec3(0.5, 0.5, vPigmentIdx), 8.0).rgb;
        vec3 rawSrgb = pow(max(rawLinear, vec3(0.0)), vec3(1.0 / 2.2));
        vec3 rawHsv = archRgb2Hsv(clamp(rawSrgb, 0.0, 1.0));
        // Separate true crimson doors / coral bricks from warm cream stucco plaster (where green tracks closely behind red)
        bool isReddish = (rawSrgb.r > rawSrgb.g * 1.62 && rawSrgb.r > rawSrgb.b * 1.68 && rawSrgb.r > 0.16);
        bool isBrickWall = (rawSrgb.r > rawSrgb.g * 1.32 && rawSrgb.r > rawSrgb.b * 1.50 && rawSrgb.g < 0.48 && vSurface != 8.);
        bool isGoldish = (rawSrgb.r > 0.62 && rawSrgb.g > 0.46 && rawSrgb.b < 0.24 && (rawSrgb.r - rawSrgb.b) > 0.42);
        bool isBluish  = (rawSrgb.b > rawSrgb.r * 1.15 && rawSrgb.b > 0.18);
        bool isBrownWood = (rawSrgb.r > rawSrgb.b * 1.20 && rawSrgb.r > rawSrgb.g * 1.08 && rawHsv.y > 0.16 && rawHsv.z < 0.64 && !isReddish && !isGoldish && vSurface != 7.0);
        bool isDarkPlaque = (rawHsv.z < 0.34 && rawHsv.y < 0.22 && vSurface == 0.0 && !isReddish && !isBluish && !isBrownWood);

        vec3 archRampCol;
        if (vSurface == 4.) {
          float upBias = clamp(archU + 0.12 * max(0.0, vNormal.y), 0.02, 0.98);
          archRampCol = mix(saSampleRamp(0.0, upBias), saSampleRamp(1.0, upBias), 0.35 * brushed(vTimber * 0.45));
        } else if (vSurface == 6.) {
          // Coral terracotta roofs (ancestral/village barrel tiles) vs cool slate blue-grey roofs (gatehouse/lanes)
          archRampCol = (rawSrgb.r > rawSrgb.b * 1.14) ? saSampleRamp(31.0, archU) : saSampleRamp(6.0, archU);
        } else if (vSurface == 8. || isBrownWood) {
          archRampCol = isReddish ? saSampleRamp(10.0, archU) : ((vSurface == 8. || rawHsv.z >= 0.30) ? saSampleRamp(11.0, archU) : saSampleRamp(12.0, archU));
        } else if (vSurface == 1. || vSurface == 9.) {
          archRampCol = saCelShadeAlbedo(diffuseColor.rgb, archU);
        } else if (vSurface == 10. || vSurface == 2. || isReddish) {
          archRampCol = isBrickWall ? saSampleRamp(9.0, archU) : saSampleRamp(10.0, archU);
        } else if (isGoldish) {
          archRampCol = saSampleRamp(14.0, archU) * 1.06;
        } else if (isBluish) {
          archRampCol = saSampleRamp(15.0, archU);
        } else if (isDarkPlaque) {
          archRampCol = saSampleRamp(13.0, archU);
        } else if (isBrickWall || (vPaint.z == 15. && rawSrgb.r > rawSrgb.g * 1.20)) {
          archRampCol = saSampleRamp(9.0, archU);
        } else if (vSurface == 7. || vPaint.z == 12. || vPaint.z == 5. || vPaint.z == 15. || vPaint.z == 26.) {
          // Warm cream-ivory Lingnan plaster walls (Row 7 cool mauve shadow -> warm cream!)
          archRampCol = saSampleRamp(7.0, archU);
        } else if (rawHsv.y < 0.16 && rawSrgb.b >= rawSrgb.r * 0.95 && rawHsv.z > 0.32) {
          // Qing-brick cool blue-grey walls & courtyard borders
          archRampCol = saSampleRamp(8.0, archU);
        } else {
          archRampCol = (rawSrgb.r > rawSrgb.b * 1.12 && rawHsv.z > 0.45) ? saSampleRamp(7.0, archU) : saSampleRamp(16.0, archU);
        }

        vec3 archCel = saTintPeriod(archRampCol, archU) * archCloud;
        reflectedLight.directDiffuse = mix(archCel, reflectedLight.directDiffuse, villageNight * 0.76);
        reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, villageNight * 0.76);
        reflectedLight.directSpecular *= (vSurface == 1. || vSurface == 9.) ? 0.22 : 0.0;
        reflectedLight.indirectSpecular *= 0.0;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Clean gentle sunlit rim highlight on eaves & leaves
        float archRim = pow(1.0 - max(dot(normalize(vNormal), normalize(vViewPosition)), 0.0), 3.4);
        float rimDay = 1.0 - villageNight * 0.85;
        if (vSurface == 6. || vSurface == 7. || vSurface == 8. || vSurface == 4.) {
          float rimStrength = vSurface == 4. ? 0.08 : 0.045;
          totalEmissiveRadiance += diffuseColor.rgb * archRim * rimStrength * rimDay * vec3(1.18, 1.06, 0.84);
        }
        float candle = 0.89 + 0.075 * sin(jlWindTime * 3.1 + vTimber.x * 2.7 + vTimber.z * 1.9)
                     + 0.035 * sin(jlWindTime * 6.9 - vTimber.x * 4.1 + vTimber.y * 2.3);
        if(vSurface==1.) {
          float paper = .66 + .28 * brushed(floor(vTimber * 1.8)) + .10 * smoothstep(0., 2., vTimber.y);
          vec3 tint = diffuseColor.rgb / max(.01, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
          totalEmissiveRadiance += villageNight * candle * paper * mix(vec3(2.40, 1.12, .32), vec3(2.08, 1.44, .82) * tint, .24);
        } else if(vSurface==9.) {
          vec2 grid = vec2(vTimber.x + vTimber.z, vTimber.y) * 4.9;
          float lattice = max(stroke(grid.x + grid.y, .09), stroke(grid.x - grid.y, .09));
          totalEmissiveRadiance += villageNight * candle * (1. - lattice) * vec3(1.52, .85, .30);
        } else if(vSurface==2.) {
          float rib = 1. - .48 * stroke(vPaint.x * 12., .065);
          float core = pow(max(0., sin(3.14159 * vPaint.y)), 1.35);
          totalEmissiveRadiance += villageNight * candle * rib * mix(vec3(.40, .02, .01), vec3(1.55, .14, .015), core);
        } else if(vSurface==10.) {
          totalEmissiveRadiance += villageNight * candle * vec3(2.05, .82, .22);
        } else if(vSurface==3.) {
          totalEmissiveRadiance += villageNight * vec3(5.1, 3.25, 1.42);
        }`,
      );
  };
  material.customProgramCacheKey = () => 'jinlin-summer-afternoon-arch-v2';
}
