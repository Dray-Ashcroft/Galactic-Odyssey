/**
 * utils/surreal.js
 * ------------------------------------------------------------------
 * Animated particle looks for epochs 1-4, so particles read as living
 * plasma / sparks / motes instead of flat glowing balls.
 *
 * surrealPoints(material, style) patches a THREE.PointsMaterial in
 * place (via onBeforeCompile), so every scene keeps using the normal
 * material API (size, opacity, color, vertexColors). Each point gets its
 * own seed (gl_VertexID), so neighbours never pulse in step.
 *
 * Styles:
 *   'plasma' - a churning, domain-warped wisp with a white-hot core
 *              (quarks, the hot early soup)
 *   'spark'  - a bright core with slowly turning flare rays
 *              (gluons, annihilation flashes, embers)
 *   'mote'   - a small soft core with a faint halo that twinkles
 *              (cooling gas, trails, filaments)
 *
 * SURREAL_TIME is one shared uniform, advanced once per frame in main.js.
 */

export const SURREAL_TIME = { value: 0 };

export const NOISE_GLSL = /* glsl */ `
  float sHash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float sNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(sHash(i + vec3(0, 0, 0)), sHash(i + vec3(1, 0, 0)), f.x),
                   mix(sHash(i + vec3(0, 1, 0)), sHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(sHash(i + vec3(0, 0, 1)), sHash(i + vec3(1, 0, 1)), f.x),
                   mix(sHash(i + vec3(0, 1, 1)), sHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float sFbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) { v += a * sNoise(p); p = p * 2.03 + 11.7; a *= 0.5; }
    return v;
  }
`;

const STYLE_GLSL = {
  plasma: /* glsl */ `
    {
      vec2 p = (gl_PointCoord - 0.5) * 2.0;
      float r = length(p);
      if (r > 1.0) discard;
      float t = uTime * 0.9 + vSeed * 0.37;
      // Domain-warped noise: the blob boils and swirls, no hard outline.
      vec3 q = vec3(p * 1.6, t);
      vec2 warp = vec2(sFbm(q + vec3(0.0, 0.0, 3.1)), sFbm(q + vec3(5.2, 1.3, 0.0))) - 0.5;
      float n = sFbm(vec3(p * 2.2 + warp * 2.2, t * 0.7));
      float n2 = sFbm(vec3(p * 5.0 + warp * 3.0, t * 1.3 + 4.0));
      // Irregular, noise-shaped edge: a ragged flame-like wisp, not a disc.
      float edgeR = 0.3 + 0.75 * n * n;
      float body = exp(-pow(r / edgeR, 2.0) * 2.2) * (1.0 - smoothstep(0.75, 1.0, r));
      float core = exp(-r * r * 28.0);
      float strands = smoothstep(0.55, 0.8, n2) * (1.0 - smoothstep(0.15, 0.95, r));
      float a = body * 0.55 + strands * 0.6 + core;
      diffuseColor.rgb = mix(diffuseColor.rgb * (0.45 + 1.0 * n2), vec3(1.0, 0.97, 0.92), core * 0.55);
      diffuseColor.a *= clamp(a, 0.0, 1.0);
    }
  `,
  spark: /* glsl */ `
    {
      vec2 p = (gl_PointCoord - 0.5) * 2.0;
      float r = length(p);
      if (r > 1.0) discard;
      float t = uTime * 0.6 + vSeed * 0.71;
      float ang = atan(p.y, p.x);
      // Thin flare rays that slowly turn and breathe.
      float rays = pow(abs(cos(ang * 2.0 + t)), 60.0) + 0.6 * pow(abs(cos(ang * 2.0 - t * 0.7 + 0.785)), 90.0);
      rays *= (1.0 - smoothstep(0.0, 1.0, r)) * (0.7 + 0.3 * sin(uTime * 5.0 + vSeed));
      float core = exp(-r * r * 30.0);
      float halo = exp(-r * r * 5.0) * 0.35;
      float a = core + halo + rays * 0.8;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), core * 0.5);
      diffuseColor.a *= clamp(a, 0.0, 1.0);
    }
  `,
  mote: /* glsl */ `
    {
      vec2 p = (gl_PointCoord - 0.5) * 2.0;
      float r = length(p);
      if (r > 1.0) discard;
      float tw = 0.65 + 0.35 * sin(uTime * (1.3 + fract(vSeed * 0.131) * 2.0) + vSeed);
      float core = exp(-r * r * 14.0);
      float halo = exp(-r * r * 3.0) * 0.28;
      float ring = smoothstep(0.08, 0.0, abs(r - 0.55)) * 0.08;
      diffuseColor.a *= clamp((core + halo + ring) * tw, 0.0, 1.0);
    }
  `,
};

export function surrealPoints(material, style = 'mote', { pulse = 0.18, maxSize = 10000 } = {}) {
  const frag = STYLE_GLSL[style];
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = SURREAL_TIME;
    shader.uniforms.uPulse = { value: pulse };
    shader.uniforms.uMaxSize = { value: maxSize }; // pixels; keeps sprites near the camera from ballooning
    shader.vertexShader = 'uniform float uTime;\nuniform float uPulse;\nuniform float uMaxSize;\nvarying float vSeed;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSeed = float(gl_VertexID);')
      .replace('gl_PointSize = size;', 'gl_PointSize = size * (1.0 + uPulse * sin(uTime * 2.3 + float(gl_VertexID) * 1.7));')
      .replace('#include <fog_vertex>', 'gl_PointSize = min(gl_PointSize, uMaxSize);\n  #include <fog_vertex>');
    shader.fragmentShader = 'uniform float uTime;\nvarying float vSeed;\n' + NOISE_GLSL + shader.fragmentShader
      .replace('#include <map_particle_fragment>', frag);
  };
  material.customProgramCacheKey = () => 'surreal-' + style + (maxSize < 10000 ? '-capped' : '');
  material.needsUpdate = true;
  return material;
}
