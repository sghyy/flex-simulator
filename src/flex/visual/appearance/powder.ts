import * as T from 'three'
import type { aaw } from '../../../appearance/aaw.ts'

type Coating = typeof aaw.powder | typeof aaw.housing

// A panel may also carry blue enamel, a black hinge or a cabin return.
// The baked region mask selects the white faces without adding a draw call.
export function applyPowder(m: T.MeshStandardMaterial, coat: Coating, mixed: boolean) {
  const previous = m.onBeforeCompile
  const key = m.customProgramCacheKey()
  const params = new T.Vector3(1 / coat.tile, coat.slope, coat.variation)
  if (!mixed) {
    m.roughness = coat.roughness
    m.metalness = coat.metalness
    if (m instanceof T.MeshPhysicalMaterial) {
      m.clearcoat = coat.clearcoat
      m.clearcoatRoughness = coat.clearcoatRoughness
    }
  }
  m.customProgramCacheKey = () => key + (mixed ? '/powder-mask' : '/powder')
  m.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer)
    // Keep the global grain control, texture and baked visibility bindings.
    if (!mixed) {
      if (shader.uniforms.finishParams) shader.uniforms.finishParams = { value: params }
      return
    }
    shader.uniforms.powderGrain = { value: params }
    shader.uniforms.powderPaint = {
      value: new T.Vector4(coat.roughness, coat.metalness, coat.clearcoat, coat.clearcoatRoughness),
    }
    shader.vertexShader =
      'attribute float powderMask; varying float vPowder;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPowder = powderMask;')
    shader.fragmentShader =
      'varying float vPowder; uniform vec3 powderGrain; uniform vec4 powderPaint;\n' +
      shader.fragmentShader
        .replace(
          'vec3 grainParams = finishParams;',
          'vec3 grainParams = mix(finishParams, powderGrain, vPowder);',
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, powderPaint.x, vPowder);
          metalnessFactor = mix(metalnessFactor, powderPaint.y, vPowder);`,
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
          #ifdef USE_CLEARCOAT
            material.clearcoat = mix(material.clearcoat, powderPaint.z, vPowder);
            material.clearcoatRoughness = mix(material.clearcoatRoughness, min(1., powderPaint.w + geometryRoughness), vPowder);
          #endif`,
        )
  }
}
