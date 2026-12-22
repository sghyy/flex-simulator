import type { MeshStandardMaterial } from 'three'

// Approximate two soft window reflections missing from the room HDR. Keep
// them in world space, with a weaker response on horizontal deck-facing
// surfaces. Widen subpixel glints while reducing their peak on distant cups.
const reflection = /* glsl */ `
  {
    vec3 eye = normalize(vViewPosition);
    vec3 ray = transformNormalByInverseViewMatrix(reflect(-eye, normal), viewMatrix);
    float grazing = 1. - saturate(dot(eye, normal));
    float gloss = saturate(1. - material.roughness * 1.55);
    float peak = max(max(totalSpecular.r, totalSpecular.g), totalSpecular.b);
    vec2 distanceToStrip = abs(vec2(dot(ray, vec3(.92, .12, .392)), dot(ray, vec3(.81, -.27, -.586))));
    vec2 width = (.055 + material.roughness * .33) * vec2(1., 2.25);
    vec2 footprint = width + .65 * fwidth(distanceToStrip);
    vec2 profile = width / footprint * (1. - smoothstep(vec2(0.), footprint, distanceToStrip));
    float horizontal = saturate(transformNormalByInverseViewMatrix(normal, viewMatrix).y);
    float shape = (profile.x + .44 * profile.y) * (1. - smoothstep(.58, .98, abs(ray.y)))
                * (.58 + .42 * grazing) * (1. - .77 * horizontal * horizontal);
    totalSpecular += mouldGloss * gloss * (1.1 * totalSpecular / (1. + 3.8 * peak)
                    + vec3(.955, .98, 1.) * .38 * shape);
  }
`

/** Share the surface response between the optical moulds and the opaque
 * rack. No extra scene light, texture or refraction pass. */
export function addMouldGloss(material: MeshStandardMaterial, strength: number) {
  const compile = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => key + '/mould-gloss-1'
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    shader.uniforms.mouldGloss = { value: strength }
    shader.fragmentShader = 'uniform float mouldGloss;\n' + shader.fragmentShader.replace(
      '#include <transmission_fragment>', reflection + '\n#include <transmission_fragment>',
    )
  }
}

// Keep the labelled GLB variants and the library tray on one finish.
export function finishTipRack(material: MeshStandardMaterial, part: 'base' | 'tray') {
  material.metalness = 0
  material.roughness = part === 'base' ? .303 : .252
  addMouldGloss(material, part === 'base' ? .105 : .40)
}
